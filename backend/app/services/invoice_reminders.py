"""Relances automatiques des factures en retard (opt-in par entreprise).

À lancer chaque jour : `python -m scripts.relancer_factures` (cron ou service compose).
Calendrier : 1re relance à J+3 après l'échéance, puis J+10, puis J+20 ; au-delà, l'artisan
reprend la main (mise en demeure, etc.). Idempotent : relancer le script le même jour
n'envoie rien de plus.
"""

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.email.sender import EmailNotConfigured
from app.models import Company, Invoice, InvoicePayment
from app.services import audit_service
from app.services.permissions import sender_active
from app.services.invoice_mailer import send_invoice_email
from app.services.late_penalties import late_penalty
from app.services.send_caps import reserve_email

log = logging.getLogger("relances")

# Jours après l'échéance pour chaque relance.
REMINDER_DAYS = (3, 10, 20)
# Garde-fou : jamais deux relances d'une même facture à moins de 5 jours d'écart.
MIN_GAP = timedelta(days=5)


@dataclass
class ReminderReport:
    sent: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    skipped_cap: list[int] = field(default_factory=list)  # entreprises au plafond


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def is_due_for_reminder(invoice: Invoice, today: date, now: datetime) -> bool:
    if invoice.status != "issued" or invoice.due_on is None:
        return False
    if invoice.reminder_count >= len(REMINDER_DAYS):
        return False
    if today < invoice.due_on + timedelta(days=REMINDER_DAYS[invoice.reminder_count]):
        return False
    return invoice.last_reminder_at is None or now - invoice.last_reminder_at >= MIN_GAP


# Reste dû : montant moins avoirs et encaissements partiels.
def _amount_due(db: Session, invoice: Invoice) -> Decimal:
    credited = db.scalar(
        select(func.coalesce(func.sum(Invoice.amount), 0)).where(
            Invoice.credited_invoice_id == invoice.id, Invoice.kind == "credit"
        )
    )
    paid = db.scalar(
        select(func.coalesce(func.sum(InvoicePayment.amount), 0)).where(
            InvoicePayment.invoice_id == invoice.id
        )
    )
    return Decimal(invoice.amount) - Decimal(credited) - Decimal(paid)


def send_due_reminders(db: Session, today: date | None = None) -> ReminderReport:
    today = today or date.today()
    now = _now()
    report = ReminderReport()
    rows = db.execute(
        select(Invoice, Company)
        .join(Company, Company.id == Invoice.company_id)
        .where(
            Company.invoice_reminders.is_(True),
            Company.is_active.is_(True),
            Invoice.status == "issued",
            Invoice.kind != "credit",
            Invoice.due_on.is_not(None),
            Invoice.due_on < today,
        )
        .order_by(Invoice.company_id, Invoice.due_on)
    ).all()

    for invoice, company in rows:
        if not is_due_for_reminder(invoice, today, now):
            continue
        snapshot = invoice.document_snapshot
        if snapshot is None or invoice.document_pdf is None:
            log.warning("Relance suspendue : original de %s à archiver", invoice.reference)
            report.failed.append(invoice.reference)
            continue
        db.refresh(invoice, with_for_update=True)
        to = invoice.sent_to
        if not to or not invoice.sent_at or not is_due_for_reminder(invoice, today, now) or not sender_active(db, invoice):
            continue
        try:
            reserve_email(company.id, idempotency_key=f"reminder:{invoice.id}:{invoice.reminder_count}")
        except HTTPException as exc:
            if exc.status_code == 429 and company.id not in report.skipped_cap:
                report.skipped_cap.append(company.id)
            continue
        try:
            due = _amount_due(db, invoice)
            send_invoice_email(
                invoice, to=to, reply_to=snapshot["reply_to"], reminder=True,
                amount_due=due,
                penalty=late_penalty(due, invoice.due_on, today) if company.reminder_penalties else None,
            )
        except EmailNotConfigured:
            log.error("SMTP non configuré : relances interrompues")
            break
        except Exception as exc:  # noqa: BLE001 — une facture en échec ne bloque pas les autres
            log.warning("Relance %s : %s", invoice.id, type(exc).__name__)
            report.failed.append(invoice.reference)
            continue

        invoice.reminder_count += 1
        invoice.last_reminder_at = now
        audit_service.record(
            db, company_id=company.id, type_="quote",
            action=f"a relancé automatiquement (n° {invoice.reminder_count}) la facture",
            target=invoice.reference, actor="Relance automatique",
        )
        db.commit()
        report.sent.append(invoice.reference)
    return report
