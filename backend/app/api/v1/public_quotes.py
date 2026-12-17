"""Consultation et décision sur un devis après vérification d’un code séparé."""

import html
import logging
import secrets
import smtplib

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from app.api.deps import DbSession
from app.config import settings
from app.core.rate_limit import (
    PUBLIC_QUOTE_CODE_LIMITER,
    PUBLIC_QUOTE_LIMITER,
    _client_ip,
    check_rate_limit,
)
from app.email.notifications import (
    _P,
    _button,
    _executor,
    _render,
    safe_send,
    send_in_background,
)
from app.email.sender import EmailNotConfigured, send_email
from app.models import Company, Quote
from app.schemas.quote import Offer
from app.services import audit_service, quote_links
from app.services.quote_offers import alternatives, select_offer
from app.services.quote_pdf import PdfUnavailable, render_quote_acceptance_pdf

logger = logging.getLogger("devis_ai.public_quotes")

router = APIRouter(prefix="/api/v1/public/quotes", tags=["public-quotes"])

class PublicQuoteLine(BaseModel):
    label: str
    quantity: float
    unit: str
    unitPrice: float
    total: float


class PublicOffer(BaseModel):
    subtotal: float
    total: float
    lines: list[PublicQuoteLine]


class PublicQuoteOut(BaseModel):
    offers: dict[str, PublicOffer] | None = None
    selectedOffer: Offer | None = None
    reference: str
    companyName: str
    total: float
    subtotal: float
    vatRate: float
    currency: str
    validUntil: str | None = None
    # pending | accepted | rejected
    state: str
    decidedAt: str | None = None
    hasPdf: bool
    lines: list[PublicQuoteLine]


class PublicQuoteAccess(BaseModel):
    token: str = Field(min_length=1, max_length=100)
    code: str | None = Field(default=None, max_length=64)


class PublicQuoteView(BaseModel):
    emailCodeAvailable: bool
    details: PublicQuoteOut | None = None


class CustomerInfo(BaseModel):
    firstName: str | None = Field(default=None, max_length=100)
    lastName: str | None = Field(default=None, max_length=100)
    email: EmailStr | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=255)
    siteAddress: str | None = Field(default=None, max_length=255)


class AcceptIn(PublicQuoteAccess):
    # Case « bon pour accord » : doit être cochée.
    agreed: bool
    selectedOffer: Offer | None = None
    customer: CustomerInfo | None = None


class RejectIn(PublicQuoteAccess):
    reason: str | None = Field(default=None, max_length=1000)


def _load(db: DbSession, request: Request, token: str, *, lock: bool = False) -> Quote:
    check_rate_limit(PUBLIC_QUOTE_LIMITER, _client_ip(request))
    statement = select(Quote).where(
        Quote.public_token_hash == quote_links.digest(token),
        Quote.company_id.in_(select(Company.id).where(Company.is_active.is_(True))),
    )
    quote = db.scalar(statement.with_for_update() if lock else statement)
    if quote is None or quote.sent_pdf is None or not quote_links.is_link_active(
        quote, quote_links.utc_now()
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide ou expiré.")
    return quote


def _require_code(quote: Quote, payload: PublicQuoteAccess) -> None:
    if not quote_links.decision_code_matches(quote, payload.code, quote_links.utc_now()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Code de devis incorrect ou expiré")


def _public_lines(quote: Quote) -> list[PublicQuoteLine]:
    return [
        PublicQuoteLine(
            label=line.label, quantity=line.quantity, unit=line.unit,
            unitPrice=line.unit_price, total=line.line_total,
        )
        for line in sorted(quote.lines, key=lambda x: x.position)
    ]


def _serialize(quote: Quote, company: Company) -> PublicQuoteOut:
    return PublicQuoteOut(
        reference=quote.reference,
        companyName=company.name,
        total=float(quote.total),
        subtotal=float(quote.subtotal),
        vatRate=float(quote.tax_rate) / 100,
        currency=quote.currency,
        validUntil=quote_links.valid_until(quote).isoformat(),
        state="pending" if quote.status == "sent" else quote.status,
        decidedAt=quote.customer_decision_at.isoformat() if quote.customer_decision_at else None,
        hasPdf=quote.sent_pdf is not None,
        lines=_public_lines(quote),
        selectedOffer=quote.selected_offer,
        offers={
            key: PublicOffer(total=variant.total, subtotal=variant.subtotal, lines=_public_lines(variant))
            for key, variant in alternatives(quote).items()
        } or None,
    )


# Prévient l'artisan par e-mail (hors requête, ne bloque jamais le client).
def _notify_artisan(quote: Quote, company: Company, accepted: bool) -> None:
    if not company.contact_email:
        return
    client = " ".join(p for p in [quote.customer_first_name, quote.customer_last_name] if p)
    who = html.escape(client or "Votre client")
    verb = "a accepté" if accepted else "a refusé"
    paragraphs = [_P.format(f"{who} {verb} le devis <strong>{html.escape(quote.reference)}</strong>.")]
    if not accepted and quote.customer_rejection_reason:
        paragraphs.append(_P.format(f"Motif : « {html.escape(quote.customer_rejection_reason)} »"))
    body = _render(
        f"Devis {quote.reference} {'accepté' if accepted else 'refusé'}",
        paragraphs,
        cta=_button(f"{settings.frontend_url.rstrip('/')}/dashboard/quotes", "Voir mes devis"),
    )
    send_in_background(
        to=company.contact_email,
        subject="Réponse à votre devis — Quottra",
        html=body,
    )


def _clean(value: str | None) -> str | None:
    value = (value or "").strip()
    return value or None


# Coordonnées saisies par le client : complètent ou corrigent celles du devis.
def _apply_customer(quote: Quote, info: CustomerInfo | None) -> None:
    if info is not None:
        for attr, value in (
            ("customer_first_name", info.firstName),
            ("customer_last_name", info.lastName),
            ("customer_phone", info.phone),
            ("customer_address", info.address),
            ("site_address", info.siteAddress),
        ):
            if _clean(value):
                setattr(quote, attr, _clean(value))
        if not quote.customer_email and info.email:
            quote.customer_email = info.email
    missing = []
    if not (quote.customer_first_name or quote.customer_last_name):
        missing.append("nom")
    if not quote.customer_address:
        missing.append("adresse")
    if missing:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Renseignez votre " + " et votre ".join(missing) + " pour accepter le devis.",
        )


def _send_confirmation(to: str, subject: str, body: str, pdf: bytes | None, name: str) -> None:
    try:
        send_email(
            to=to, subject=subject, html=body,
            attachments=[(name, pdf, "application/pdf")] if pdf else None,
        )
    except (EmailNotConfigured, smtplib.SMTPException, OSError):
        logger.exception("Confirmation d'acceptation non envoyée")


# Accusé d'acceptation au client, avec le PDF définitif (hors requête).
def _confirm_to_client(quote: Quote, company: Company) -> None:
    if not quote.customer_email:
        return
    body = _render(
        f"Devis {quote.reference} accepté",
        [
            _P.format("Bonjour,"),
            _P.format(
                f"Votre acceptation du devis <strong>{html.escape(quote.reference)}</strong> "
                f"a bien été transmise à <strong>{html.escape(company.name)}</strong>. "
                "Vous trouverez le devis en pièce jointe."
            ),
        ],
    )
    _executor.submit(
        _send_confirmation, quote.customer_email,
        f"Confirmation : devis {quote.reference} accepté — {company.name}",
        body, quote.accepted_pdf, f"devis-{quote.reference}-accepte.pdf",
    )


def _decide(db, request: Request, quote: Quote, target: str) -> None:
    quote.status = target
    quote.customer_decision_at = quote_links.utc_now()
    quote.customer_decision_ip = _client_ip(request)[:45]
    quote.customer_decision_user_agent = (request.headers.get("user-agent") or "")[:255] or None
    quote_links.revoke_link(quote)
    audit_service.record(
        db, company_id=quote.company_id, type_="quote",
        action="a accepté le devis" if target == "accepted" else "a refusé le devis",
        target=quote.reference, actor="Le client",
    )


@router.post("/view", response_model=PublicQuoteView)
def get_public_quote(payload: PublicQuoteAccess, request: Request, db: DbSession) -> PublicQuoteView:
    quote = _load(db, request, payload.token)
    details = None
    if payload.code is not None:
        _require_code(quote, payload)
        details = _serialize(quote, db.get(Company, quote.company_id))
    return PublicQuoteView(emailCodeAvailable=bool(quote.customer_email), details=details)


@router.post("/code", status_code=status.HTTP_204_NO_CONTENT)
def request_quote_code(payload: PublicQuoteAccess, request: Request, db: DbSession) -> None:
    quote = _load(db, request, payload.token, lock=True)
    if not quote.customer_email:
        raise HTTPException(status.HTTP_409_CONFLICT, "Demandez le code à l'entreprise.")
    check_rate_limit(PUBLIC_QUOTE_CODE_LIMITER, f"quote:{quote.id}")
    code = secrets.token_urlsafe(9)
    body = _render("Code d’accès au devis", [
        _P.format(f"Votre code de consultation et de décision est <strong>{code}</strong>."),
        _P.format("Ce code expire dans 15 minutes."),
    ])
    if not safe_send(to=quote.customer_email, subject="Votre code d’accès au devis — Quottra", html=body):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Envoi du code impossible")
    quote.public_decision_hash = quote_links.digest(code)
    quote.public_decision_expires_at = quote_links.utc_now() + quote_links.CODE_TTL
    db.commit()


@router.post("/pdf")
def get_public_quote_pdf(payload: PublicQuoteAccess, request: Request, db: DbSession) -> Response:
    quote = _load(db, request, payload.token)
    _require_code(quote, payload)
    return Response(
        content=quote.sent_pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="devis-{quote.reference}.pdf"'},
    )


@router.post("/accept", response_model=PublicQuoteOut)
def accept_public_quote(
    payload: AcceptIn, request: Request, db: DbSession
) -> PublicQuoteOut:
    quote = _load(db, request, payload.token, lock=True)
    _require_code(quote, payload)
    if not payload.agreed:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Cochez « Bon pour accord » pour accepter le devis.",
        )
    select_offer(quote, payload.selectedOffer)
    _decide(db, request, quote, "accepted")
    _apply_customer(quote, payload.customer)
    company = db.get(Company, quote.company_id)
    try:
        quote.accepted_pdf = render_quote_acceptance_pdf(quote)
    except PdfUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Génération du PDF indisponible") from exc
    db.commit()
    db.refresh(quote)
    _notify_artisan(quote, company, accepted=True)
    _confirm_to_client(quote, company)
    return _serialize(quote, company)


@router.post("/reject", response_model=PublicQuoteOut)
def reject_public_quote(
    payload: RejectIn, request: Request, db: DbSession
) -> PublicQuoteOut:
    quote = _load(db, request, payload.token, lock=True)
    _require_code(quote, payload)
    _decide(db, request, quote, "rejected")
    reason = (payload.reason or "").strip()
    quote.customer_rejection_reason = reason or None
    db.commit()
    db.refresh(quote)
    company = db.get(Company, quote.company_id)
    _notify_artisan(quote, company, accepted=False)
    return _serialize(quote, company)
