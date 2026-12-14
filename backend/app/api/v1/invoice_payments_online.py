"""Paiement des factures par carte : onboarding Stripe Connect de l'artisan, page de
paiement publique du client, webhook Connect."""

import logging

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
    clientName: str
    amount: float
    amountDue: float
    issuedOn: str
    dueOn: str | None = None
    state: str  # "a_payer" | "payee" | "annulee"
    cardPayment: bool  # paiement par carte disponible


def _load(db, request: Request, token: str, *, lock: bool = False) -> tuple[Invoice, Company]:
    check_rate_limit(PUBLIC_PAY_LIMITER, _client_ip(request))
    statement = select(Invoice).where(Invoice.payment_token == token, Invoice.kind != "credit")
    invoice = db.scalar(statement.with_for_update() if lock else statement) if len(token) <= 64 else None
    company = db.get(Company, invoice.company_id) if invoice else None
    if invoice is None or company is None or not company.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien de paiement invalide")
    return invoice, company


@public_router.get("/{token}", response_model=PublicInvoiceOut)
def public_invoice(token: str, request: Request, db: DbSession) -> PublicInvoiceOut:
    invoice, company = _load(db, request, token)
    due = stripe_connect.amount_due(db, invoice) if invoice.status == "issued" else 0
    state = {"issued": "a_payer", "paid": "payee", "cancelled": "annulee"}[invoice.status]
    if state == "a_payer" and due <= 0:
        state = "payee"
    return PublicInvoiceOut(
        reference=invoice.reference, companyName=company.name,
        clientName=invoice.customer_name or "Client", amount=float(invoice.amount),
        amountDue=float(due), issuedOn=invoice.issued_on.isoformat(),
        dueOn=invoice.due_on.isoformat() if invoice.due_on else None, state=state,
        cardPayment=stripe_connect.card_payment_available(company) and state == "a_payer",
    )


# Crée la session Stripe Checkout du reste dû et renvoie son URL.
@public_router.post("/{token}/checkout", response_model=UrlOut)
def public_checkout(token: str, request: Request, db: DbSession) -> UrlOut:
    invoice, company = _load(db, request, token)
    if not stripe_connect.card_payment_available(company):
        raise HTTPException(status.HTTP_409_CONFLICT, "Paiement par carte indisponible")
    due = stripe_connect.amount_due(db, invoice) if invoice.status == "issued" else 0
    if due < stripe_connect.MIN_AMOUNT:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette facture n'est plus à régler")
    try:
        return UrlOut(url=stripe_connect.checkout_url(invoice, company, due))
    except stripe.StripeError:
        log.exception("Stripe Connect : échec du paiement (facture %s)", invoice.id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Paiement par carte momentanément indisponible") from None
