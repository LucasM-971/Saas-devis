"""Factures : émises depuis un devis accepté, suivies jusqu'à l'encaissement."""

import re
import smtplib
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import ActiveMembership, DbSession
from app.api.v1.quote_templates import active_template_config
from app.email.sender import EmailNotConfigured
from app.models import Company, Invoice, Quote, User
from app.services import audit_service
from app.services.invoice_mailer import send_invoice_email
from app.services.invoice_pdf import render_invoice_pdf
from app.services.permissions import require_verified_email, require_writer
from app.services.quote_pdf import PdfUnavailable
from app.services.send_caps import assert_quote_send_cap

router = APIRouter(prefix="/api/v1/invoices", tags=["invoices"])


class InvoiceOut(BaseModel):
    id: str
    reference: str
    quoteId: str | None = None
    quoteReference: str | None = None
    clientName: str
    kind: Literal["acompte", "solde"]
    status: Literal["emise", "payee", "annulee"]
    amount: float
    issuedOn: str
    dueOn: str | None = None
    paidOn: str | None = None
    notes: str | None = None
    clientEmail: str | None = None
    sentAt: str | None = None
    sentTo: str | None = None


class InvoiceCreate(BaseModel):
    quoteId: str
    kind: Literal["acompte", "solde"] = "solde"
    amount: float = Field(gt=0)
    dueOn: date | None = None
    notes: str | None = Field(default=None, max_length=2000)


class InvoiceSend(BaseModel):
    # Par défaut : l'e-mail du client sur le devis.
    to: EmailStr | None = None


class InvoiceStatusUpdate(BaseModel):
    status: Literal["emise", "payee", "annulee"]


_KIND_TO_EN = {"acompte": "deposit", "solde": "final"}
_KIND_TO_FR = {v: k for k, v in _KIND_TO_EN.items()}
_STATUS_TO_EN = {"emise": "issued", "payee": "paid", "annulee": "cancelled"}
_STATUS_TO_FR = {v: k for k, v in _STATUS_TO_EN.items()}
# Transitions permises : une facture payée ou annulée est figée.
_TRANSITIONS = {"issued": {"paid", "cancelled"}, "paid": set(), "cancelled": set()}


def _serialize(
    invoice: Invoice, quote_ref: str | None, client_email: str | None = None
) -> InvoiceOut:
    return InvoiceOut(
        id=str(invoice.id),
        reference=invoice.reference,
        quoteId=str(invoice.quote_id) if invoice.quote_id else None,
        quoteReference=quote_ref,
        clientName=invoice.customer_name or "Client",
        kind=_KIND_TO_FR[invoice.kind],
        status=_STATUS_TO_FR[invoice.status],
        amount=float(invoice.amount),
        issuedOn=invoice.issued_on.isoformat(),
        dueOn=invoice.due_on.isoformat() if invoice.due_on else None,
        paidOn=invoice.paid_on.isoformat() if invoice.paid_on else None,
        notes=invoice.notes,
        clientEmail=client_email,
        sentAt=invoice.sent_at.isoformat() if invoice.sent_at else None,
        sentTo=invoice.sent_to,
    )


# Prochaine référence FAC-<année>-NNNN, sans trou (verrou sur l'entreprise).
def _next_reference(db: Session, company_id: int) -> str:
    db.execute(select(Company.id).where(Company.id == company_id).with_for_update())
    prefix = f"FAC-{date.today().year}-"
    refs = db.scalars(
        select(Invoice.reference).where(
            Invoice.company_id == company_id, Invoice.reference.like(f"{prefix}%")
        )
    ).all()
    max_n = max((int(m.group(1)) for r in refs if (m := re.search(r"-(\d+)$", r))), default=0)
    return f"{prefix}{max_n + 1:04d}"


def _get_invoice(db: Session, invoice_id: int, company_id: int) -> Invoice:
    invoice = db.get(Invoice, invoice_id)
    if invoice is None or invoice.company_id != company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Facture introuvable")
    return invoice


def _serialize_with_quote(db: Session, invoice: Invoice) -> InvoiceOut:
    quote = db.get(Quote, invoice.quote_id) if invoice.quote_id else None
    return _serialize(
        invoice, quote.reference if quote else None, quote.customer_email if quote else None
    )


@router.get("", response_model=list[InvoiceOut])
def list_invoices(db: DbSession, membership: ActiveMembership) -> list[InvoiceOut]:
    rows = db.execute(
        select(Invoice, Quote.reference, Quote.customer_email)
        .outerjoin(Quote, Quote.id == Invoice.quote_id)
        .where(Invoice.company_id == membership.company_id)
        .order_by(Invoice.issued_on.desc(), Invoice.id.desc())
    ).all()
    return [_serialize(invoice, ref, email) for invoice, ref, email in rows]


@router.post("", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
def create_invoice(body: InvoiceCreate, db: DbSession, membership: ActiveMembership) -> InvoiceOut:
    require_writer(membership)
    try:
        quote_id = int(body.quoteId)
    except ValueError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Devis introuvable") from None
    quote = db.get(Quote, quote_id)
    if quote is None or quote.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Devis introuvable")
    if quote.status != "accepted":
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Seul un devis accepté peut être facturé"
        )

    # Le total facturé (hors factures annulées) ne peut pas dépasser le devis.
    already = db.scalars(
        select(Invoice.amount).where(
            Invoice.quote_id == quote.id, Invoice.status != "cancelled"
        )
    ).all()
    amount = Decimal(str(body.amount)).quantize(Decimal("0.01"))
    remaining = Decimal(quote.total or 0) - sum(already, Decimal(0))
    if amount > remaining:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Montant supérieur au reste à facturer ({remaining:.2f} €)",
        )

    invoice = Invoice(
        company_id=membership.company_id,
        quote_id=quote.id,
        reference=_next_reference(db, membership.company_id),
        customer_name=" ".join(
            p for p in [quote.customer_first_name, quote.customer_last_name] if p
        )
        or None,
        kind=_KIND_TO_EN[body.kind],
        status="issued",
        amount=amount,
        issued_on=date.today(),
        due_on=body.dueOn,
        notes=body.notes,
        created_by=membership.user_id,
    )
    db.add(invoice)
    db.flush()
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action=f"a émis la facture {invoice.reference} pour le devis", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invoice)
    return _serialize(invoice, quote.reference, quote.customer_email)


@router.patch("/{invoice_id}/status", response_model=InvoiceOut)
def update_invoice_status(
    invoice_id: int, body: InvoiceStatusUpdate, db: DbSession, membership: ActiveMembership
) -> InvoiceOut:
    require_writer(membership)
    invoice = _get_invoice(db, invoice_id, membership.company_id)
    target = _STATUS_TO_EN[body.status]
    if target not in _TRANSITIONS[invoice.status]:
        raise HTTPException(status.HTTP_409_CONFLICT, "Changement de statut impossible")
    invoice.status = target
    if target == "paid":
        invoice.paid_on = date.today()
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a marqué payée la facture" if target == "paid" else "a annulé la facture",
        target=invoice.reference, actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invoice)
    return _serialize_with_quote(db, invoice)


# PDF de la facture, régénéré à la demande depuis la facture et son devis.
def _build_pdf(db: Session, invoice: Invoice, company: Company, quote: Quote | None) -> bytes:
    # Sur un solde : acomptes non annulés émis avant lui sur le même devis.
    previous: list[Invoice] = []
    if quote is not None and invoice.kind == "final":
        previous = list(
            db.scalars(
                select(Invoice)
                .where(
                    Invoice.quote_id == quote.id,
                    Invoice.kind == "deposit",
                    Invoice.status != "cancelled",
                    Invoice.id < invoice.id,
                )
                .order_by(Invoice.id)
            ).all()
        )
    try:
        return render_invoice_pdf(
            invoice, quote, company, previous, template=active_template_config(db, company)
        )
    except PdfUnavailable as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Génération du PDF indisponible sur ce serveur (WeasyPrint).",
        ) from exc


@router.get("/{invoice_id}/pdf")
def invoice_pdf(invoice_id: int, db: DbSession, membership: ActiveMembership) -> Response:
    invoice = _get_invoice(db, invoice_id, membership.company_id)
    company = db.get(Company, membership.company_id)
    quote = db.get(Quote, invoice.quote_id) if invoice.quote_id else None
    pdf = _build_pdf(db, invoice, company, quote)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{invoice.reference}.pdf"'},
    )


# Envoie la facture (PDF joint) au client. Renvoi possible : sert aussi de relance.
@router.post("/{invoice_id}/send", response_model=InvoiceOut)
def send_invoice(
    invoice_id: int, body: InvoiceSend, db: DbSession, membership: ActiveMembership
) -> InvoiceOut:
    require_writer(membership)
    sender = db.get(User, membership.user_id)
    require_verified_email(sender)
    invoice = _get_invoice(db, invoice_id, membership.company_id)
    if invoice.status == "cancelled":
        raise HTTPException(status.HTTP_409_CONFLICT, "Une facture annulée ne s'envoie pas.")
    quote = db.get(Quote, invoice.quote_id) if invoice.quote_id else None
    to = body.to or (quote.customer_email if quote else None)
    if not to:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Aucun e-mail client : renseignez l'adresse du destinataire.",
        )
    company = db.get(Company, membership.company_id)
    assert_quote_send_cap(db, company.id)
    pdf = _build_pdf(db, invoice, company, quote)
    try:
        # Le client répond à l'artisan, pas à l'adresse no-reply de la plateforme.
        reply_to = company.contact_email or (sender.email if sender else None)
        send_invoice_email(invoice, company, pdf, to=to, reply_to=reply_to)
    except EmailNotConfigured as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Envoi d'e-mails non configuré sur ce serveur (SMTP).",
        ) from exc
    except (smtplib.SMTPException, OSError) as exc:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            "L'envoi de l'e-mail a échoué. Vérifiez l'adresse du client ou réessayez.",
        ) from exc

    invoice.sent_at = datetime.now(timezone.utc).replace(tzinfo=None)
    invoice.sent_to = to
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a envoyé la facture par e-mail", target=invoice.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invoice)
    return _serialize(
        invoice, quote.reference if quote else None, quote.customer_email if quote else None
    )
