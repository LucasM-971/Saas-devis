"""Paiement des factures par carte : onboarding Stripe Connect de l'artisan, page de
paiement publique du client, webhook Connect."""

import logging
from hashlib import sha256
from datetime import UTC, datetime, timedelta

from app.services.permissions import require_writer, require_verified_email

import stripe
from fastapi import APIRouter, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.api.deps import ActiveMembership, CurrentUser, DbSession
from app.config import settings
from app.core.rate_limit import PUBLIC_PAY_LIMITER, _client_ip, check_rate_limit
from app.models import Company, Invoice
from app.services import audit_service, stripe_connect

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/billing/connect", tags=["billing"])
public_router = APIRouter(prefix="/api/v1/public/invoices", tags=["public-invoices"])


class ConnectStatusOut(BaseModel):
    available: bool  # Stripe configuré sur la plateforme
    linked: bool  # compte Stripe créé (onboarding commencé)
    ready: bool  # paiements par carte activés
    feePercent: float  # commission de la plateforme


class UrlOut(BaseModel):
    url: str


def _status(company: Company) -> ConnectStatusOut:
    return ConnectStatusOut(
        available=stripe_connect.enabled(),
        linked=bool(company.stripe_connect_account_id),
        ready=stripe_connect.card_payment_available(company),
        feePercent=settings.stripe_connect_fee_percent,
    )


def _owner(db, membership) -> Company:
    if membership.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Réservé au propriétaire de l'entreprise")
    if not stripe_connect.enabled():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Paiement en ligne non configuré")
    return db.get(Company, membership.company_id, with_for_update=True, populate_existing=True)


@router.get("", response_model=ConnectStatusOut)
def connect_status(db: DbSession, membership: ActiveMembership) -> ConnectStatusOut:
    return _status(db.get(Company, membership.company_id))


# Crée (au besoin) le compte Express et renvoie le lien d'inscription Stripe.
@router.post("/onboard", response_model=UrlOut)
def onboard(db: DbSession, membership: ActiveMembership, user: CurrentUser) -> UrlOut:
    company = _owner(db, membership)
    try:
        url = stripe_connect.onboarding_url(db, company, user.email)
    except stripe.StripeError as exc:
        log.exception("Stripe Connect : échec de l'onboarding (entreprise %s)", company.id)
        if stripe_connect.connect_not_enabled(exc):
            # Connect pas encore activé sur le compte Stripe de la plateforme.
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "Stripe Connect n'est pas activé sur la plateforme"
            ) from None
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Stripe a refusé l'inscription") from None
    audit_service.record(
        db, company_id=company.id, type_="quote", actor_user_id=user.id,
        action="a ouvert l'inscription Stripe pour le paiement par carte", target=company.name,
    )
    db.commit()
    return UrlOut(url=url)


# Retour de Stripe : relit l'état du compte sans attendre le webhook.
@router.post("/refresh", response_model=ConnectStatusOut)
def refresh(db: DbSession, membership: ActiveMembership) -> ConnectStatusOut:
    company = _owner(db, membership)
    try:
        stripe_connect.refresh_status(db, company)
    except stripe.StripeError:
        log.exception("Stripe Connect : échec de la relecture (entreprise %s)", company.id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Stripe indisponible") from None
    return _status(company)


# Tableau de bord Stripe Express de l'artisan (virements, remboursements).
@router.post("/dashboard", response_model=UrlOut)
def stripe_dashboard(db: DbSession, membership: ActiveMembership) -> UrlOut:
    company = _owner(db, membership)
    if not company.stripe_connect_account_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Aucun compte Stripe relié")
    try:
        return UrlOut(url=stripe_connect.dashboard_url(company))
    except stripe.StripeError:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Stripe indisponible") from None


# Webhook des comptes connectés (endpoint « Connect » dans Stripe, secret distinct).
@router.post("/webhook", include_in_schema=False)
async def connect_webhook(
    request: Request, db: DbSession, stripe_signature: str | None = Header(None)
) -> dict[str, bool]:
    if not stripe_connect.enabled():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Paiement en ligne non configuré")
    payload = await request.body()
    try:
        event = stripe_connect.parse_event(payload, stripe_signature)
    except (ValueError, stripe.SignatureVerificationError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Signature invalide") from None
    await run_in_threadpool(stripe_connect.handle_event, db, event)
    return {"received": True}


# ─── Page publique /payer/<jeton> ────────────────────────────────────────────

class PublicInvoiceOut(BaseModel):
    reference: str
    companyName: str
    amountDue: float


links_router = APIRouter(prefix="/api/v1/invoices", tags=["invoices"])


def _now():
    return datetime.now(UTC).replace(tzinfo=None)


def _digest(token):
    return sha256(token.encode()).hexdigest()


def _invalid():
    return HTTPException(404, "Lien de paiement invalide")


@links_router.post("/{invoice_id}/payment-link", response_model=UrlOut)
def issue_link(invoice_id: int, db: DbSession, membership: ActiveMembership, user: CurrentUser):
    require_writer(membership)
    require_verified_email(user)
    company = db.get(Company, membership.company_id, with_for_update=True, populate_existing=True)
    invoice = db.scalar(select(Invoice).where(
        Invoice.id == invoice_id, Invoice.company_id == membership.company_id
    ).with_for_update())
    if (not invoice or invoice.kind == "credit" or invoice.status != "issued"
            or not company.is_active or not stripe_connect.card_payment_available(company)
            or stripe_connect.amount_due(db, invoice) < stripe_connect.MIN_AMOUNT):
        raise _invalid()
    token = stripe_connect.new_token()
    invoice.payment_token = _digest(token)
    invoice.payment_expires_at = _now() + timedelta(days=7)
    invoice.payment_revoked_at = None
    db.commit()
    return UrlOut(url=f"{settings.frontend_url.rstrip('/')}/payer/{token}")


@links_router.delete("/{invoice_id}/payment-link", status_code=204)
def revoke_link(invoice_id: int, db: DbSession, membership: ActiveMembership) -> None:
    require_writer(membership)
    invoice = db.scalar(select(Invoice).where(
        Invoice.id == invoice_id, Invoice.company_id == membership.company_id
    ).with_for_update())
    if not invoice:
        raise _invalid()
    invoice.payment_revoked_at = _now()
    db.commit()


def _load(db, token):
    digest = _digest(token)
    company_id = db.scalar(select(Invoice.company_id).where(Invoice.payment_token == digest))
    if not company_id:
        raise _invalid()
    company = db.get(Company, company_id, with_for_update=True, populate_existing=True)
    invoice = db.scalar(select(Invoice).where(
        Invoice.payment_token == digest, Invoice.company_id == company_id,
        Invoice.kind != "credit", Invoice.status == "issued",
        Invoice.payment_revoked_at.is_(None),
    ).with_for_update().execution_options(populate_existing=True))
    if (not invoice or not company or not company.is_active or not invoice.payment_expires_at
            or invoice.payment_expires_at <= _now() or not stripe_connect.card_payment_available(company)):
        raise _invalid()
    due = stripe_connect.amount_due(db, invoice)
    if due < stripe_connect.MIN_AMOUNT:
        raise _invalid()
    return invoice, company, due


@public_router.get("/{token}", response_model=PublicInvoiceOut)
def public_invoice(token: str, request: Request, db: DbSession) -> PublicInvoiceOut:
    check_rate_limit(PUBLIC_PAY_LIMITER, _client_ip(request))
    db.connection(execution_options={"isolation_level": "READ COMMITTED"})
    invoice, company, due = _load(db, token)
    return PublicInvoiceOut(reference=invoice.reference, companyName=company.name, amountDue=float(due))


@public_router.post("/{token}/checkout", response_model=UrlOut)
def public_checkout(token: str, request: Request, db: DbSession) -> UrlOut:
    check_rate_limit(PUBLIC_PAY_LIMITER, _client_ip(request))
    db.connection(execution_options={"isolation_level": "READ COMMITTED"})
    invoice, company, due = _load(db, token)
    cents = int(due * 100)
    if (invoice.checkout_cents != cents or not invoice.checkout_created_at
            or invoice.checkout_created_at <= _now() - timedelta(hours=24)):
        invoice.checkout_key = stripe_connect.new_token()
        invoice.checkout_created_at = _now()
        invoice.checkout_cents = cents
        invoice.checkout_session_id = None
        # La clé survit à la perte de la réponse du prestataire.
        db.commit()
        db.connection(execution_options={"isolation_level": "READ COMMITTED"})
        invoice, company, due = _load(db, token)
        if invoice.checkout_cents != int(due * 100):
            raise _invalid()
    try:
        url = stripe_connect.checkout_url(invoice, company, due)
        db.commit()
        return UrlOut(url=url)
    except stripe.StripeError:
        log.warning("Connect : échec du paiement (facture %s)", invoice.id)
        raise HTTPException(502, "Paiement par carte momentanément indisponible") from None
