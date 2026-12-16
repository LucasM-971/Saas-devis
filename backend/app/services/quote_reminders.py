"""Relances des devis envoyés par e-mail après activation par l'entreprise."""

import logging
from datetime import datetime, timedelta
from html import escape

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, lazyload

from app.email.sender import EmailNotConfigured, _html_to_text, send_email
from app.models import Company, Quote, User
from app.models.quote import QuoteReply
from app.schemas.company import QuoteReminderStep, default_steps
from app.services import audit_service, quote_links
from app.services.invoice_reminders import ReminderReport
from app.services.permissions import sender_active
from app.services.quote_replies import active_domain, new_address
from app.services.send_caps import reserve_email

log = logging.getLogger("relances.devis")


def due_step(company: Company, quote: Quote, now: datetime) -> QuoteReminderStep | None:
    if (
        not company.is_active
        or not company.quote_reminders
        or not quote.reminder_to
        or quote.reminder_to != quote.customer_email
        or quote.email_status != "sent"
        or not quote.sent_at
        or quote.email_reply_count
        or quote.customer_decision_at
        or quote.status != "sent"
        or not quote.public_token_hash
        or quote_links.valid_until(quote) < now.date()
        or (quote.last_reminder_at and now - quote.last_reminder_at < timedelta(days=1))
    ):
        return None
    steps = company.quote_reminder_steps or default_steps()
    if quote.reminder_count >= len(steps):
        return None
    step = QuoteReminderStep.model_validate(steps[quote.reminder_count])
    return step if now >= quote.sent_at + timedelta(days=step.days) else None


def render(step: QuoteReminderStep, company: Company, quote: Quote) -> tuple[str, str]:
    values = {
        "client": " ".join(
            filter(None, [quote.customer_first_name, quote.customer_last_name])
        )
        or "client",
        "entreprise": company.name,
        "reference": quote.reference,
        "validite": quote_links.valid_until(quote).strftime("%d/%m/%Y"),
    }
    subject = " ".join(step.subject.format_map(values).splitlines())
    body = escape(step.message.format_map(values)).replace("\n", "<br>")
    return subject, f'<div style="font:16px/1.6 sans-serif;color:#0f172a">{body}</div>'


def send_due_quote_reminders(
    db: Session, now: datetime | None = None
) -> ReminderReport:
    now = now or quote_links.utc_now()
    report = ReminderReport()
    candidates = db.execute(
        select(Quote.company_id, Quote.id)
        .join(Company, Company.id == Quote.company_id)
        .where(
            Company.quote_reminders.is_(True),
            Company.is_active.is_(True),
            Quote.status == "sent",
            Quote.reminder_to.is_not(None),
            Quote.sent_at <= now - timedelta(days=1),
            Quote.reminder_count < 3,
            Quote.valid_until >= now.date(),
        )
        .order_by(Quote.sent_at, Quote.id)
    ).all()
    db.rollback()
    for company_id, quote_id in candidates:
        if company_id in report.skipped_cap:
            continue
        try:
            # Même ordre de verrouillage que la désactivation dans les réglages.
            with db.begin():
                company = db.get(
                    Company, company_id, with_for_update=True, populate_existing=True
                )
                quote = db.get(
                    Quote,
                    quote_id,
                    with_for_update=True,
                    populate_existing=True,
                    options=[lazyload(Quote.lines)],
                )
                if not company or not quote or quote.company_id != company_id:
                    continue
                step = due_step(company, quote, now)
                if not step or not sender_active(db, quote):
                    continue
                subject, html = render(step, company, quote)
                if quote.reply_address and not active_domain(db):
                    # Impossible de vérifier les réponses, différer la relance.
                    continue
                quote.reply_address = quote.reply_address or new_address(db)
                reply_to = quote.reply_address or company.contact_email or db.get(User, quote.sender_id).email
                reserve_email(
                    company_id,
                    idempotency_key=f"quote-reminder:{quote.id}:{quote.reminder_count}",
                )
                send_email(
                    to=quote.reminder_to, subject=subject, html=html, reply_to=reply_to
                )
                quote.reminder_count += 1
                quote.last_reminder_at = now
                db.add(QuoteReply(
                    quote_id=quote.id, kind="reminder",
                    provider_id=f"reminder:{quote.id}:{quote.reminder_count}",
                    sender=company.name, subject=subject[:500],
                    body=_html_to_text(html)[:15000], received_at=now,
                ))
                reference = quote.reference
                audit_service.record(
                    db,
                    company_id=company_id,
                    type_="quote",
                    actor="Relance automatique",
                    action=f"a envoyé la relance n° {quote.reminder_count} du devis",
                    target=reference,
                )
            report.sent.append(reference)
        except HTTPException as exc:
            if exc.status_code == 429:
                report.skipped_cap.append(company_id)
            elif exc.status_code != 409:
                raise
        except EmailNotConfigured:
            log.error("SMTP non configuré, relances de devis interrompues")
            report.failed.append(str(quote_id))
            break
        except (OSError, ValueError) as exc:
            log.warning(
                "Échec de la relance du devis %s (%s)", quote_id, type(exc).__name__
            )
            report.failed.append(str(quote_id))
    return report
