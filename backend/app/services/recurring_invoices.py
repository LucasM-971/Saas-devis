"""Émission des factures récurrentes (contrats d'entretien, abonnements).

À lancer chaque jour : `python -m scripts.factures_recurrentes`. Chaque modèle actif dont la
date d'émission est atteinte produit une facture (sans devis), puis avance d'une période.
Idempotent : une échéance émise fait avancer `next_on`, relancer le même jour n'émet rien.
"""

import calendar
import logging
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Company, Invoice, RecurringInvoice
from app.services.permissions import sender_active
from app.services import audit_service

log = logging.getLogger("recurrentes")

_MONTHS = {"monthly": 1, "quarterly": 3, "yearly": 12}


def add_period(day: date, frequency: str, anchor_day: int | None = None) -> date:
    """Date + 1 période ; le 31 devient le dernier jour des mois plus courts."""
    months = day.month - 1 + _MONTHS[frequency]
    year, month = day.year + months // 12, months % 12 + 1
    wanted = anchor_day or day.day
    return date(year, month, min(wanted, calendar.monthrange(year, month)[1]))


@dataclass
class RecurringReport:
    issued: list[str] = field(default_factory=list)
    sent: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)


def issue_invoice(db: Session, recurring: RecurringInvoice, company: Company, issued_on: date) -> Invoice:
    """Crée et archive la facture d'une échéance (sans commit)."""
    from app.api.v1.invoices import _next_reference, _render_document
    from app.services.payment_info import online_payment_url, payment_lines

    invoice = Invoice(
        company_id=company.id,
        recurring_id=recurring.id,
        reference=_next_reference(db, company.id),
        customer_name=recurring.customer_name,
        customer_address=recurring.customer_address,
        kind="final",
        status="issued",
        amount=recurring.amount,
        issued_on=issued_on,
        due_on=issued_on + timedelta(days=recurring.due_days),
        notes="\n".join(p for p in [recurring.label, recurring.notes] if p),
        created_by=recurring.created_by,
    )
    db.add(invoice)
    db.flush()
    invoice.document_pdf = _render_document(db, invoice, company, None)
    invoice.document_snapshot = {
        "company_name": company.name,
        "client_email": recurring.customer_email,
        "reply_to": company.contact_email,
        "payment_lines": payment_lines(company),
        "payment_link": online_payment_url(company),
    }
    audit_service.record(
        db, company_id=company.id, type_="quote", actor="Facturation récurrente",
        action="a émis automatiquement la facture récurrente", target=invoice.reference,
    )
    return invoice


def run_due(db: Session, today: date | None = None) -> RecurringReport:
    from app.email.sender import EmailNotConfigured
    from app.services.invoice_mailer import send_invoice_email
    from app.services.send_caps import reserve_email

    today = today or date.today()
    report = RecurringReport()
    ids = db.scalars(
        select(RecurringInvoice.id)
        .join(Company, Company.id == RecurringInvoice.company_id)
        .where(
            RecurringInvoice.active.is_(True),
            RecurringInvoice.next_on <= today,
            Company.is_active.is_(True),
        )
        .order_by(RecurringInvoice.company_id, RecurringInvoice.id)
    ).all()
    for rid in ids:
        recurring = db.get(RecurringInvoice, rid, with_for_update=True)
        company = db.get(Company, recurring.company_id, with_for_update=True)
        if not recurring.active or recurring.next_on > today:
            db.rollback()
            continue
        if not company.is_active or not sender_active(db, recurring):
            recurring.active = False
            db.commit()
            continue
        try:
            invoice = issue_invoice(db, recurring, company, today)
        except HTTPException as exc:  # PDF indisponible : on réessaiera demain
            log.warning("Facture récurrente %s non émise : %s", rid, exc.detail)
            db.rollback()
            report.failed.append(f"modèle {rid}")
            continue
        # Une seule facture par passage, même après plusieurs périodes manquées.
        anchor = recurring.next_on.day
        while recurring.next_on <= today:
            recurring.next_on = add_period(recurring.next_on, recurring.frequency, anchor)
        if recurring.end_on and recurring.next_on > recurring.end_on:
            recurring.active = False
        db.commit()
        report.issued.append(invoice.reference)

        db.refresh(recurring, with_for_update=True)
        if not sender_active(db, recurring) or recurring.customer_email != invoice.document_snapshot["client_email"]:
            db.rollback()
            continue
        to = recurring.customer_email
        if not (recurring.auto_send and to):
            continue
        try:
            reserve_email(company.id, idempotency_key=f"recurring:{invoice.id}")
            send_invoice_email(invoice, to=to, reply_to=company.contact_email)
        except EmailNotConfigured:
            log.error("SMTP non configuré : facture %s non envoyée", invoice.reference)
            continue
        except Exception as exc:  # noqa: BLE001 — l'envoi d'une facture ne bloque pas les autres
            log.warning("Envoi facture %s : %s", invoice.id, type(exc).__name__)
            continue
        invoice.sent_at = datetime.now(UTC).replace(tzinfo=None)
        invoice.sender_id, invoice.sender_version = recurring.sender_id, recurring.sender_version
        invoice.sent_to = to
        db.commit()
        report.sent.append(invoice.reference)
    return report
