"""Lien public envoyé au client : consulter, accepter ou refuser son devis.

Aucune authentification : le jeton (32 octets aléatoires) fait office de clé.
Le client y complète ses coordonnées avant d'accepter. La décision passe toujours par un POST, jamais
par le GET, pour que les antivirus de messagerie qui pré-ouvrent les liens
ne puissent pas accepter un devis à la place du client.
"""

import html
import logging
import smtplib
from datetime import date, datetime, timezone

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DbSession
from app.config import settings
from app.core.rate_limit import PUBLIC_QUOTE_LIMITER, _client_ip, check_rate_limit
from app.api.v1.quote_templates import active_template_config
from app.email.notifications import _P, _button, _executor, _render, send_in_background
from app.email.sender import EmailNotConfigured, send_email
from app.models import Company, Quote
from app.services import audit_service
from app.services.quote_pdf import PdfUnavailable, render_quote_pdf

logger = logging.getLogger("devis_ai.public_quotes")

router = APIRouter(prefix="/api/v1/public/quotes", tags=["public-quotes"])

_STATE_LABELS = {"sent": "pending", "accepted": "accepted", "rejected": "rejected"}


class PublicQuoteLine(BaseModel):
    label: str
    quantity: float
    unit: str
    unitPrice: float
    total: float


class PublicQuoteOut(BaseModel):
    reference: str
    companyName: str
    clientName: str
    total: float
    subtotal: float
    vatRate: float
    currency: str
    validUntil: str | None = None
    # pending | accepted | rejected | expired
    state: str
    decidedAt: str | None = None
    hasPdf: bool
    # Coordonnées connues, pré-remplies dans le formulaire du client.
    customer: "CustomerInfo"
    lines: list[PublicQuoteLine]


class CustomerInfo(BaseModel):
    firstName: str | None = Field(default=None, max_length=100)
    lastName: str | None = Field(default=None, max_length=100)
    email: str | None = Field(default=None, max_length=255)
    phone: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=255)
    siteAddress: str | None = Field(default=None, max_length=255)


class AcceptIn(BaseModel):
    # Case « bon pour accord » : doit être cochée.
    agreed: bool
    customer: CustomerInfo | None = None


class RejectIn(BaseModel):
    reason: str | None = Field(default=None, max_length=1000)


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _load(db, request: Request, token: str) -> Quote:
    check_rate_limit(PUBLIC_QUOTE_LIMITER, _client_ip(request))
    if not token or len(token) > 100:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide ou expiré.")
    quote = db.scalar(select(Quote).where(Quote.public_token == token))
    if quote is None or quote.status not in ("sent", "accepted", "rejected", "expired"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lien invalide ou expiré.")
    return quote


def _is_past_validity(quote: Quote) -> bool:
    return quote.valid_until is not None and quote.valid_until < date.today()


def _state(quote: Quote) -> str:
    if quote.status == "sent" and _is_past_validity(quote):
        return "expired"
    return _STATE_LABELS.get(quote.status, "expired")


def _serialize(quote: Quote, company: Company) -> PublicQuoteOut:
    client = " ".join(p for p in [quote.customer_first_name, quote.customer_last_name] if p)
    return PublicQuoteOut(
        reference=quote.reference,
        companyName=company.name,
        clientName=client,
        total=float(quote.total),
        subtotal=float(quote.subtotal),
        vatRate=float(quote.tax_rate) / 100,
        currency=quote.currency,
        validUntil=quote.valid_until.isoformat() if quote.valid_until else None,
        state=_state(quote),
        decidedAt=quote.customer_decision_at.isoformat() if quote.customer_decision_at else None,
        hasPdf=quote.sent_pdf is not None,
        customer=CustomerInfo(
            firstName=quote.customer_first_name,
            lastName=quote.customer_last_name,
            email=quote.customer_email,
            phone=quote.customer_phone,
            address=quote.customer_address,
            siteAddress=quote.site_address,
        ),
        lines=[
            PublicQuoteLine(
                label=line.label,
                quantity=float(line.quantity),
                unit=line.unit,
                unitPrice=float(line.unit_price),
                total=float(line.line_total),
            )
            for line in sorted(quote.lines, key=lambda x: x.position)
        ],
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
        cta=_button(f"{settings.frontend_url.rstrip('/')}/app/quotes", "Voir mes devis"),
    )
    send_in_background(
        to=company.contact_email,
        subject=f"Devis {quote.reference} {'accepté' if accepted else 'refusé'} par le client",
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
            ("customer_email", info.email),
            ("customer_phone", info.phone),
            ("customer_address", info.address),
            ("site_address", info.siteAddress),
        ):
            if _clean(value):
                setattr(quote, attr, _clean(value))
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
    if quote.customer_email and "@" not in quote.customer_email:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Adresse e-mail invalide.")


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
        body, quote.sent_pdf, f"devis-{quote.reference}.pdf",
    )


def _decide(db, request: Request, quote: Quote, target: str) -> None:
    if quote.status != "sent":
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce devis a déjà reçu une réponse.")
    if _is_past_validity(quote):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "La durée de validité de ce devis est dépassée. Contactez l'entreprise.",
        )
    quote.status = target
    quote.customer_decision_at = _now()
    quote.customer_decision_ip = _client_ip(request)[:45]
    quote.customer_decision_user_agent = (request.headers.get("user-agent") or "")[:255] or None
    audit_service.record(
        db, company_id=quote.company_id, type_="quote",
        action="a accepté le devis" if target == "accepted" else "a refusé le devis",
        target=quote.reference, actor="Le client",
    )


PublicQuoteOut.model_rebuild()


@router.get("/{token}", response_model=PublicQuoteOut)
def get_public_quote(token: str, request: Request, db: DbSession) -> PublicQuoteOut:
    quote = _load(db, request, token)
    return _serialize(quote, db.get(Company, quote.company_id))


@router.get("/{token}/pdf")
def get_public_quote_pdf(token: str, request: Request, db: DbSession) -> Response:
    quote = _load(db, request, token)
    if quote.sent_pdf is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "PDF indisponible.")
    return Response(
        content=quote.sent_pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="devis-{quote.reference}.pdf"'},
    )


@router.post("/{token}/accept", response_model=PublicQuoteOut)
def accept_public_quote(
    token: str, payload: AcceptIn, request: Request, db: DbSession
) -> PublicQuoteOut:
    quote = _load(db, request, token)
    if not payload.agreed:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Cochez « Bon pour accord » pour accepter le devis.",
        )
    _decide(db, request, quote, "accepted")
    _apply_customer(quote, payload.customer)
    company = db.get(Company, quote.company_id)
    # PDF définitif avec les coordonnées saisies par le client.
    try:
        quote.sent_pdf = render_quote_pdf(
            quote, company, template=active_template_config(db, company)
        )
    except PdfUnavailable:
        logger.warning("PDF non régénéré à l'acceptation (%s)", quote.reference)
    db.commit()
    db.refresh(quote)
    _notify_artisan(quote, company, accepted=True)
    _confirm_to_client(quote, company)
    return _serialize(quote, company)


@router.post("/{token}/reject", response_model=PublicQuoteOut)
def reject_public_quote(
    token: str, payload: RejectIn, request: Request, db: DbSession
) -> PublicQuoteOut:
    quote = _load(db, request, token)
    _decide(db, request, quote, "rejected")
    reason = (payload.reason or "").strip()
    quote.customer_rejection_reason = reason or None
    db.commit()
    db.refresh(quote)
    company = db.get(Company, quote.company_id)
    _notify_artisan(quote, company, accepted=False)
    return _serialize(quote, company)
