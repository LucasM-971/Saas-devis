"""Relances automatiques des factures en retard (opt-in par entreprise).

À lancer chaque jour : `python -m scripts.relancer_factures` (cron ou service compose).
Calendrier : 1re relance à J+3 après l'échéance, puis J+10, puis J+20 ; au-delà, l'artisan
reprend la main (mise en demeure, etc.). Idempotent : relancer le script le même jour
n'envoie rien de plus.
"""

import logging
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.quote_templates import active_template_config
from app.config import settings
from app.email.sender import EmailNotConfigured
from app.models import Company, Invoice, Quote
from app.services import audit_service
from app.services.invoice_mailer import send_invoice_email
from app.services.invoice_pdf import previous_deposits, render_invoice_pdf
from app.services.send_caps import client_emails_last_24h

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


def send_due_reminders(db: Session, today: date | None = None) -> ReminderReport:
    today = today or date.today()
    now = _now()
    report = ReminderReport()
    rows = db.execute(
        select(Invoice, Company, Quote)
        .join(Company, Company.id == Invoice.company_id)
        .outerjoin(Quote, Quote.id == Invoice.quote_id)
        .where(
            Company.invoice_reminders.is_(True),
            Company.is_active.is_(True),
            Invoice.status == "issued",
            Invoice.due_on.is_not(None),
            Invoice.due_on < today,
        )
        .order_by(Invoice.company_id, Invoice.due_on)
    ).all()

    for invoice, company, quote in rows:
        if not is_due_for_reminder(invoice, today, now):
            continue
        to = invoice.sent_to or (quote.customer_email if quote else None)
        if not to:
            continue
        if client_emails_last_24h(db, company.id) >= settings.daily_quote_emails_per_company:
            if company.id not in report.skipped_cap:
                report.skipped_cap.append(company.id)
            continue
        try:
            pdf = render_invoice_pdf(
                invoice, quote, company, previous_deposits(db, invoice, quote),
                template=active_template_config(db, company),
            )
            send_invoice_email(
                invoice, company, pdf, to=to, reply_to=company.contact_email, reminder=True
            )
        except EmailNotConfigured:
            log.error("SMTP non configuré : relances interrompues")
            break
        except Exception as exc:  # noqa: BLE001 — une facture en échec ne bloque pas les autres
            log.warning("Relance %s échouée : %s", invoice.reference, exc)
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
