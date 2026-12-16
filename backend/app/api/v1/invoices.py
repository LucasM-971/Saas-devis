"""Factures : émises depuis un devis accepté, suivies jusqu'à l'encaissement."""

import re
import smtplib
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import (
    APIRouter,
    File,
    Form,
    Header,
    HTTPException,
    Response,
    UploadFile,
    status,
)
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased

from fastapi import Depends
from app.services.permissions import document_allowed
from app.api.deps import require_recent_auth, ActiveMembership, CurrentUser, DbSession
from app.api.v1.quote_templates import active_template_config
from app.email.sender import EmailNotConfigured
from app.models import Company, Invoice, InvoicePayment, Quote, User
from app.services import audit_service, invoice_export
from app.services.invoice_mailer import send_invoice_email
from app.services.invoice_pdf import previous_deposits, render_invoice_pdf
from app.services.late_penalties import late_penalty
from app.services.payment_info import online_payment_url, payment_lines
from app.services.permissions import (
    authorize_sender,
    require_admin,
    require_owner_password,
    require_verified_email,
    require_writer,
)
from app.services.quote_pdf import PdfUnavailable
from app.services.send_caps import reserve_email

router = APIRouter(prefix="/api/v1/invoices", tags=["invoices"])
MAX_ARCHIVE_BYTES = 8 * 1024 * 1024


class PaymentOut(BaseModel):
    id: str
    amount: float
    paidOn: str
    method: Literal["virement", "cheque", "especes", "carte", "autre"]
    note: str | None = None


class LatePenaltyOut(BaseModel):
    days: int
    rate: float  # % annuel (taux BCE + 10 points)
    interest: float
    recoveryFee: float  # client professionnel uniquement


class InvoiceOut(BaseModel):
    id: str
    reference: str
    quoteId: str | None = None
    quoteReference: str | None = None
    clientName: str
    kind: Literal["acompte", "solde", "avoir"]
    status: Literal["emise", "payee", "annulee"]
    amount: float
    # Avoir : facture corrigée. Facture : total des avoirs émis sur elle.
    creditedInvoiceId: str | None = None
    creditedInvoiceReference: str | None = None
    creditedAmount: float = 0
    # Encaissements (partiels ou total) ; reste dû = amount − creditedAmount − paidAmount.
    paidAmount: float = 0
    amountDue: float = 0
    # Émise avec au moins un encaissement, mais pas encore soldée.
    partiallyPaid: bool = False
    # Pénalités de retard calculées à ce jour (facture échue et non soldée).
    latePenalty: LatePenaltyOut | None = None
    payments: list[PaymentOut] = []
    issuedOn: str
    dueOn: str | None = None
    paidOn: str | None = None
    notes: str | None = None
    clientEmail: str | None = None
    sentAt: str | None = None
    sentTo: str | None = None
    reminderCount: int = 0
    lastReminderAt: str | None = None
    documentArchived: bool
    customerAddress: str | None = None
    recurringId: str | None = None


class InvoiceCreate(BaseModel):
    quoteId: str
    kind: Literal["acompte", "solde"] = "solde"
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2, allow_inf_nan=False)
    dueOn: date | None = None
    notes: str | None = Field(default=None, max_length=2000)


class CreditNoteCreate(BaseModel):
    # Par défaut : tout le montant encore non compensé de la facture.
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2, allow_inf_nan=False)
    reason: str = Field(min_length=3, max_length=500)


class PaymentCreate(BaseModel):
    # Par défaut : tout le reste dû.
    amount: Decimal | None = Field(default=None, gt=0, max_digits=12, decimal_places=2, allow_inf_nan=False)
    paidOn: date | None = None
    method: Literal["virement", "cheque", "especes", "carte", "autre"] = "virement"
    note: str | None = Field(default=None, max_length=255)


class InvoiceSend(BaseModel):
    # Par défaut : l'e-mail du client sur le devis.
    to: EmailStr | None = None


class InvoiceStatusUpdate(BaseModel):
    # L'annulation passe par un avoir (POST /{id}/credit-note), jamais par un statut.
    status: Literal["emise", "payee"]


_KIND_TO_EN = {"acompte": "deposit", "solde": "final"}
_KIND_TO_FR = {**{v: k for k, v in _KIND_TO_EN.items()}, "credit": "avoir"}
_STATUS_TO_EN = {"emise": "issued", "payee": "paid", "annulee": "cancelled"}
_STATUS_TO_FR = {v: k for k, v in _STATUS_TO_EN.items()}
_METHOD_TO_EN = {
    "virement": "transfer", "cheque": "check", "especes": "cash", "carte": "card", "autre": "other",
}
_METHOD_TO_FR = {v: k for k, v in _METHOD_TO_EN.items()}


def _serialize(
    invoice: Invoice, quote_ref: str | None, client_email: str | None = None,
    *, credited_ref: str | None = None, credited_amount: Decimal | None = None,
    payments: list[InvoicePayment] | None = None,
) -> InvoiceOut:
    payments = payments or []
    paid = sum((p.amount for p in payments), Decimal(0))
    due = (
        max(Decimal(0), Decimal(invoice.amount) - Decimal(credited_amount or 0) - paid)
        if invoice.kind != "credit" and invoice.status == "issued" else Decimal(0)
    )
    penalty = late_penalty(due, invoice.due_on)
    return InvoiceOut(
        id=str(invoice.id),
        reference=invoice.reference,
        quoteId=str(invoice.quote_id) if invoice.quote_id else None,
        quoteReference=quote_ref,
        clientName=invoice.customer_name or "Client",
        kind=_KIND_TO_FR[invoice.kind],
        status=_STATUS_TO_FR[invoice.status],
        amount=float(invoice.amount),
        creditedInvoiceId=str(invoice.credited_invoice_id) if invoice.credited_invoice_id else None,
        creditedInvoiceReference=credited_ref,
        creditedAmount=float(credited_amount or 0),
        paidAmount=float(paid),
        amountDue=float(due),
        partiallyPaid=invoice.status == "issued" and paid > 0 and due > 0,
        latePenalty=LatePenaltyOut(
            days=penalty.days, rate=float(penalty.rate), interest=float(penalty.interest),
            recoveryFee=float(penalty.recovery_fee),
        ) if penalty else None,
        payments=[
            PaymentOut(
                id=str(p.id), amount=float(p.amount), paidOn=p.paid_on.isoformat(),
                method=_METHOD_TO_FR[p.method], note=p.note,
            )
            for p in payments
        ],
        issuedOn=invoice.issued_on.isoformat(),
        dueOn=invoice.due_on.isoformat() if invoice.due_on else None,
        paidOn=invoice.paid_on.isoformat() if invoice.paid_on else None,
        notes=invoice.notes,
        clientEmail=(invoice.document_snapshot or {}).get("client_email", client_email),
        sentAt=invoice.sent_at.isoformat() if invoice.sent_at else None,
        sentTo=invoice.sent_to,
        reminderCount=invoice.reminder_count or 0,
        lastReminderAt=invoice.last_reminder_at.isoformat() if invoice.last_reminder_at else None,
        documentArchived=invoice.document_snapshot is not None,
        customerAddress=invoice.customer_address,
        recurringId=str(invoice.recurring_id) if invoice.recurring_id else None,
    )


# Prochaine référence FAC-<année>-NNNN (avoirs : AV-<année>-NNNN), sans trou
# (verrou sur l'entreprise).
def _next_reference(db: Session, company_id: int, kind: str = "FAC") -> str:
    prefix = f"{kind}-{date.today().year}-"
    refs = db.scalars(
        select(Invoice.reference).where(
            Invoice.company_id == company_id, Invoice.reference.like(f"{prefix}%")
        ).with_for_update()
    ).all()
    max_n = max((int(m.group(1)) for r in refs if (m := re.search(r"-(\d+)$", r))), default=0)
    return f"{prefix}{max_n + 1:04d}"


def _get_invoice(db: Session, invoice_id: int, company_id: int, *, lock: bool = False) -> Invoice:
    statement = select(Invoice).where(Invoice.id == invoice_id, Invoice.company_id == company_id)
    invoice = db.scalar(statement.with_for_update() if lock else statement)
    if invoice is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Facture introuvable")
    return invoice


# Total des avoirs déjà émis sur une facture.
def _credited_total(db: Session, invoice_id: int, *, lock: bool = False) -> Decimal:
    statement = select(Invoice.amount).where(
        Invoice.credited_invoice_id == invoice_id, Invoice.kind == "credit"
    )
    amounts = db.scalars(statement.with_for_update() if lock else statement).all()
    return sum(amounts, Decimal(0))


def _payments(db: Session, invoice_id: int, *, lock: bool = False) -> list[InvoicePayment]:
    statement = (
        select(InvoicePayment)
        .where(InvoicePayment.invoice_id == invoice_id)
        .order_by(InvoicePayment.paid_on, InvoicePayment.id)
    )
    return list(db.scalars(statement.with_for_update() if lock else statement).all())


# Statut déduit des encaissements et des avoirs : payée quand ils couvrent le montant
# (avec au moins un encaissement), annulée quand les avoirs seuls la compensent.
def _settle(invoice: Invoice, credited: Decimal, payments: list[InvoicePayment]) -> None:
    # Un retour au même montant après annulation reste une nouvelle tentative.
    invoice.checkout_key = invoice.checkout_session_id = None
    invoice.checkout_cents = invoice.checkout_created_at = None
    paid = sum((p.amount for p in payments), Decimal(0))
    if paid > 0 and paid + credited >= invoice.amount:
        invoice.status = "paid"
        invoice.paid_on = max(p.paid_on for p in payments)
    elif paid == 0 and credited >= invoice.amount:
        invoice.status = "cancelled"
        invoice.paid_on = None
    else:
        invoice.status = "issued"
        invoice.paid_on = None


def _serialize_with_quote(db: Session, invoice: Invoice) -> InvoiceOut:
    quote = db.get(Quote, invoice.quote_id) if invoice.quote_id else None
    credited = db.get(Invoice, invoice.credited_invoice_id) if invoice.credited_invoice_id else None
    return _serialize(
        invoice, quote.reference if quote else None, quote.customer_email if quote else None,
        credited_ref=credited.reference if credited else None,
        credited_amount=_credited_total(db, invoice.id) if invoice.kind != "credit" else None,
        payments=_payments(db, invoice.id),
    )


@router.get("", response_model=list[InvoiceOut])
def list_invoices(db: DbSession, membership: ActiveMembership) -> list[InvoiceOut]:
    target = aliased(Invoice)
    rows = db.execute(
        select(Invoice, Quote.reference, Quote.customer_email, target.reference)
        .outerjoin(Quote, Quote.id == Invoice.quote_id)
        .outerjoin(target, target.id == Invoice.credited_invoice_id)
        .where(Invoice.company_id == membership.company_id)
        .order_by(Invoice.issued_on.desc(), Invoice.id.desc())
    ).all()
    credits = dict(db.execute(
        select(Invoice.credited_invoice_id, func.sum(Invoice.amount))
        .where(Invoice.company_id == membership.company_id, Invoice.kind == "credit")
        .group_by(Invoice.credited_invoice_id)
    ).all())
    payments: dict[int, list[InvoicePayment]] = {}
    for p in db.scalars(
        select(InvoicePayment)
        .where(InvoicePayment.company_id == membership.company_id)
        .order_by(InvoicePayment.paid_on, InvoicePayment.id)
    ):
        payments.setdefault(p.invoice_id, []).append(p)
    return [
        _serialize(
            invoice, ref, email, credited_ref=credited_ref,
            credited_amount=credits.get(invoice.id) if invoice.kind != "credit" else None,
            payments=payments.get(invoice.id),
        )
        for invoice, ref, email, credited_ref in rows
    ]


# Export comptable des factures émises sur la période (et des encaissements pour le FEC).
@router.get("/export", dependencies=[Depends(require_recent_auth)])
def export_invoices(
    db: DbSession, membership: ActiveMembership,
    format: Literal["csv", "fec"] = "csv",
    start: date | None = None, end: date | None = None,
) -> Response:
    require_admin(membership)
    today = date.today()
    start = start or date(today.year, 1, 1)
    end = end or today
    if start > end:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Période invalide")
    company = db.get(Company, membership.company_id)
    if format == "fec":
        content = invoice_export.export_fec(db, company, start, end).encode("utf-8")
        filename, media = invoice_export.fec_filename(company, end), "text/plain; charset=utf-8"
    else:
        content = invoice_export.export_csv(db, company, start, end).encode("utf-8")
        filename, media = f"factures-{start.isoformat()}-{end.isoformat()}.csv", "text/csv; charset=utf-8"
    return Response(
        content=content, media_type=media,
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )


@router.post("", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
def create_invoice(body: InvoiceCreate, db: DbSession, membership: ActiveMembership) -> InvoiceOut:
    require_writer(membership)
    try:
        quote_id = int(body.quoteId)
    except ValueError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Devis introuvable") from None
    company = db.get(Company, membership.company_id, with_for_update=True)
    quote = db.scalar(select(Quote).where(
        Quote.id == quote_id, Quote.company_id == membership.company_id
    ).with_for_update())
    if quote is None or quote.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Devis introuvable")
    if quote.status != "accepted":
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Seul un devis accepté peut être facturé"
        )

    issued_on = date.today()
    if body.dueOn is not None and body.dueOn < issued_on:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "La date d’échéance ne peut pas précéder la date d’émission.",
        )

    # Le total facturé net (hors factures annulées, moins les avoirs partiels)
    # ne peut pas dépasser le devis.
    remaining = Decimal(quote.total or 0) - _net_invoiced(db, quote.id)
    amount = body.amount.quantize(Decimal("0.01"))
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
        issued_on=issued_on,
        due_on=body.dueOn,
        notes=body.notes,
        created_by=membership.user_id,
    )
    db.add(invoice)
    db.flush()
    invoice.document_pdf = _render_document(db, invoice, company, quote)
    invoice.document_snapshot = {
        "company_name": company.name,
        "client_email": quote.customer_email,
        "reply_to": company.contact_email,
        "payment_lines": payment_lines(company),
        "payment_link": online_payment_url(company),
    }
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action=f"a émis la facture {invoice.reference} pour le devis", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invoice)
    return _serialize(invoice, quote.reference, quote.customer_email)


# Net facturé sur un devis : factures non annulées, moins les avoirs partiels qui les
# corrigent (une facture entièrement compensée est passée en "cancelled").
def _net_invoiced(db: Session, quote_id: int) -> Decimal:
    rows = db.scalars(
        select(Invoice).where(Invoice.quote_id == quote_id).with_for_update()
    ).all()
    live = {i.id for i in rows if i.kind != "credit" and i.status != "cancelled"}
    invoiced = sum((i.amount for i in rows if i.id in live), Decimal(0))
    credited = sum(
        (i.amount for i in rows if i.kind == "credit" and i.credited_invoice_id in live),
        Decimal(0),
    )
    return invoiced - credited


# Émet un avoir (total ou partiel) sur une facture. Seule façon d'annuler une facture
# émise : la facture d'origine reste numérotée et archivée, l'avoir la compense.
@router.post("/{invoice_id}/credit-note", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
def create_credit_note(
    invoice_id: int, body: CreditNoteCreate, db: DbSession, membership: ActiveMembership
) -> InvoiceOut:
    require_writer(membership)
    company = db.get(Company, membership.company_id, with_for_update=True)
    target = _get_invoice(db, invoice_id, membership.company_id, lock=True)
    if target.kind == "credit":
        raise HTTPException(status.HTTP_409_CONFLICT, "Un avoir ne se corrige pas par un avoir")
    if target.status == "cancelled":
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette facture est déjà annulée")
    if target.document_snapshot is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "L’original de cette facture doit être archivé")
    creditable = Decimal(target.amount) - _credited_total(db, target.id, lock=True)
    amount = (body.amount or creditable).quantize(Decimal("0.01"))
    if amount > creditable:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Montant supérieur au reste de la facture ({creditable:.2f} €)",
        )

    quote = db.get(Quote, target.quote_id) if target.quote_id else None
    note = Invoice(
        company_id=company.id,
        quote_id=target.quote_id,
        credited_invoice_id=target.id,
        reference=_next_reference(db, company.id, "AV"),
        customer_name=target.customer_name,
        kind="credit",
        status="issued",
        amount=amount,
        issued_on=date.today(),
        notes=body.reason,
        created_by=membership.user_id,
    )
    db.add(note)
    db.flush()
    note.document_pdf = _render_document(db, note, company, quote, credited=target)
    note.document_snapshot = {
        "company_name": company.name,
        "client_email": target.document_snapshot.get("client_email"),
        "reply_to": company.contact_email,
        "payment_lines": [],
        "payment_link": None,
    }
    # Un avoir sur une facture payée vaut remboursement : elle reste payée.
    if target.status == "issued":
        _settle(target, Decimal(target.amount) - creditable + amount, _payments(db, target.id, lock=True))
    audit_service.record(
        db, company_id=company.id, type_="quote",
        action=f"a émis l'avoir {note.reference} sur la facture", target=target.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(note)
    return _serialize(
        note, quote.reference if quote else None, quote.customer_email if quote else None,
        credited_ref=target.reference,
    )


def _record_payment(
    db: Session, membership, invoice: Invoice, body: PaymentCreate
) -> InvoicePayment:
    if invoice.kind == "credit" or invoice.status != "issued":
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette facture n'est plus à encaisser")
    credited = _credited_total(db, invoice.id, lock=True)
    payments = _payments(db, invoice.id, lock=True)
    due = Decimal(invoice.amount) - credited - sum((p.amount for p in payments), Decimal(0))
    amount = (body.amount or due).quantize(Decimal("0.01"))
    if amount > due:
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"Montant supérieur au reste dû ({due:.2f} €)"
        )
    paid_on = body.paidOn or date.today()
    if paid_on > date.today() or paid_on < invoice.issued_on:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Date d'encaissement entre l'émission de la facture et aujourd'hui",
        )
    payment = InvoicePayment(
        company_id=invoice.company_id, invoice_id=invoice.id, amount=amount, paid_on=paid_on,
        method=_METHOD_TO_EN[body.method], note=body.note, created_by=membership.user_id,
    )
    db.add(payment)
    payments.append(payment)
    _settle(invoice, credited, payments)
    audit_service.record(
        db, company_id=invoice.company_id, type_="quote",
        action=f"a enregistré un encaissement de {amount:.2f} € sur la facture",
        target=invoice.reference, actor_user_id=membership.user_id,
    )
    return payment


# Encaissement partiel ou total. La facture passe en payée quand le reste dû tombe à 0.
@router.post("/{invoice_id}/payments", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
def add_payment(
    invoice_id: int, body: PaymentCreate, db: DbSession, membership: ActiveMembership
) -> InvoiceOut:
    require_writer(membership)
    db.execute(select(Company.id).where(Company.id == membership.company_id).with_for_update())
    invoice = _get_invoice(db, invoice_id, membership.company_id, lock=True)
    _record_payment(db, membership, invoice, body)
    db.commit()
    db.refresh(invoice)
    return _serialize_with_quote(db, invoice)


# Supprime un encaissement saisi par erreur : la facture redevient due si besoin.
@router.delete("/{invoice_id}/payments/{payment_id}", response_model=InvoiceOut)
def delete_payment(
    invoice_id: int, payment_id: int, db: DbSession, membership: ActiveMembership
) -> InvoiceOut:
    require_writer(membership)
    db.execute(select(Company.id).where(Company.id == membership.company_id).with_for_update())
    invoice = _get_invoice(db, invoice_id, membership.company_id, lock=True)
    payments = _payments(db, invoice.id, lock=True)
    payment = next((p for p in payments if p.id == payment_id), None)
    if payment is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Encaissement introuvable")
    db.delete(payment)
    payments.remove(payment)
    _settle(invoice, _credited_total(db, invoice.id, lock=True), payments)
    audit_service.record(
        db, company_id=invoice.company_id, type_="quote",
        action=f"a supprimé un encaissement de {payment.amount:.2f} € sur la facture",
        target=invoice.reference, actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invoice)
    return _serialize_with_quote(db, invoice)


# Raccourci « Marquer payée » : encaisse tout le reste dû, daté du jour.
@router.patch("/{invoice_id}/status", response_model=InvoiceOut)
def update_invoice_status(
    invoice_id: int, body: InvoiceStatusUpdate, db: DbSession, membership: ActiveMembership
) -> InvoiceOut:
    require_writer(membership)
    db.execute(select(Company.id).where(Company.id == membership.company_id).with_for_update())
    invoice = _get_invoice(db, invoice_id, membership.company_id, lock=True)
    if _STATUS_TO_EN[body.status] != "paid" or invoice.kind == "credit" or invoice.status != "issued":
        raise HTTPException(status.HTTP_409_CONFLICT, "Changement de statut impossible")
    _record_payment(db, membership, invoice, PaymentCreate(method="autre"))
    db.commit()
    db.refresh(invoice)
    return _serialize_with_quote(db, invoice)


def _render_document(
    db: Session, invoice: Invoice, company: Company, quote: Quote | None,
    *, credited: Invoice | None = None,
) -> bytes:
    previous = previous_deposits(db, invoice, quote)
    try:
        return render_invoice_pdf(
            invoice, quote, company, previous, template=active_template_config(db, company),
            credited=credited,
        )
    except PdfUnavailable as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Génération du PDF indisponible sur ce serveur (WeasyPrint).",
        ) from exc


@router.get("/{invoice_id}/pdf")
def invoice_pdf(invoice_id: int, db: DbSession, membership: ActiveMembership) -> Response:
    invoice = _get_invoice(db, invoice_id, membership.company_id)
    if not document_allowed(db, membership, "invoice", invoice.id):
        raise HTTPException(403, "Accès au document refusé")
    pdf = _archived_pdf(invoice)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{invoice.reference}.pdf"',
            "Cache-Control": "no-store",
        },
    )


def _archived_pdf(invoice: Invoice) -> bytes:
    if not invoice.document_snapshot or invoice.document_pdf is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "L’original de cette facture doit être archivé")
    return invoice.document_pdf


@router.post("/archive/{invoice_id}", response_model=InvoiceOut)
def archive_legacy_invoice(
    invoice_id: int, db: DbSession, membership: ActiveMembership, user: CurrentUser,
    file: UploadFile = File(...), password: str = Form(max_length=128),
) -> InvoiceOut:
    require_owner_password(membership, user, password)
    invoice = _get_invoice(db, invoice_id, membership.company_id, lock=True)
    if invoice.document_snapshot is not None or invoice.document_pdf is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette facture est déjà archivée")
    pdf = file.file.read(MAX_ARCHIVE_BYTES + 1)
    if len(pdf) > MAX_ARCHIVE_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Fichier trop volumineux")
    if not pdf.startswith(b"%PDF-") or not pdf.rstrip().endswith(b"%%EOF"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Fournissez le PDF original de la facture")
    company = db.get(Company, membership.company_id)
    quote = db.get(Quote, invoice.quote_id) if invoice.quote_id else None
    from app.services.archive_check import check_archive
    check_archive(pdf)
    invoice.document_pdf = pdf
    invoice.document_snapshot = {
        "company_name": company.name,
        "client_email": invoice.sent_to or (quote.customer_email if quote else None),
        "reply_to": company.contact_email,
        "payment_lines": [],
        "payment_link": None,
    }
    audit_service.record(
        db, company_id=company.id, type_="quote", actor_user_id=user.id,
        action="a archivé l'original de la facture", target=invoice.reference,
    )
    db.commit()
    return _serialize_with_quote(db, invoice)


# Envoie la facture (PDF joint) au client. Renvoi possible : sert aussi de relance.
@router.post("/{invoice_id}/send", response_model=InvoiceOut)
def send_invoice(
    invoice_id: int, body: InvoiceSend, db: DbSession, membership: ActiveMembership,
    idempotency_key: str | None = Header(default=None, max_length=128),
) -> InvoiceOut:
    require_writer(membership)
    sender = db.get(User, membership.user_id)
    require_verified_email(sender)
    invoice = _get_invoice(db, invoice_id, membership.company_id, lock=True)
    if invoice.status == "cancelled":
        raise HTTPException(status.HTTP_409_CONFLICT, "Une facture annulée ne s'envoie pas.")
    _archived_pdf(invoice)
    to = body.to or invoice.sent_to or invoice.document_snapshot["client_email"]
    if not to:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Aucun e-mail client : renseignez l'adresse du destinataire.",
        )
    company = db.get(Company, membership.company_id)
    reserve_email(company.id, idempotency_key=f"invoice:{invoice.id}:{idempotency_key}" if idempotency_key else None)
    try:
        # Le client répond à l'artisan, pas à l'adresse no-reply de la plateforme.
        reply_to = invoice.document_snapshot["reply_to"] or sender.email
        send_invoice_email(invoice, to=to, reply_to=reply_to)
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
    authorize_sender(invoice, sender)
    invoice.sent_to = to
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a envoyé la facture par e-mail", target=invoice.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invoice)
    return _serialize_with_quote(db, invoice)
