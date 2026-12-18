"""Résumé facultatif, réservé aux destinataires administrateurs encore autorisés."""

import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import date
from html import escape

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.database import SessionLocal
from app.email import notifications
from app.models import AIDelivery, AIRecipient, User
from app.services.ai_limits import report

logger = logging.getLogger(__name__)


def available(user):
    return bool(
        settings.email_mode == "smtp"
        and settings.smtp_host
        and user.is_active
        and user.email_verified_at
        and user.two_factor_enabled
        and str(user.id) in {v.strip() for v in settings.superadmin_user_ids.split(",")}
        and user.email.lower() != settings.demo_account_email.lower()
        and user.email.lower() != "lucas@atelier-dupont.fr"
    )


def digest(db):
    recipients = db.execute(
        select(AIRecipient, User)
        .join(User, User.id == AIRecipient.user_id)
        .order_by(AIRecipient.user_id)
        .with_for_update(skip_locked=True)
    ).all()
    if not recipients:
        return
    monitoring = report(db)
    month = date.fromisoformat(monitoring["month"] + "-01")
    for recipient, user in recipients:
        if not available(user) or user.email != recipient.email:
            continue
        sent = set(
            db.execute(
                select(AIDelivery.company_id, AIDelivery.reason).where(
                    AIDelivery.user_id == user.id, AIDelivery.month == month
                )
            )
        )
        pending = {
            (row["id"], a["kind"]): escape(row["name"]) + " · " + escape(a["message"])
            for row in monitoring["companies"]
            for a in row["alerts"]
            if (row["id"], a["kind"]) not in sent
        }
        if not pending:
            continue
        link = escape(
            settings.frontend_url.rstrip("/") + "/dashboard/admin?section=limits"
        )
        lines = "".join(
            f"<li>{message}</li>" for message in list(pending.values())[:50]
        )
        html = f'<p>Alertes IA du mois {monitoring["month"]} (UTC)</p><ul>{lines}</ul><a href="{link}">Voir les {len(pending)} alertes dans la console</a>'
        if notifications.safe_send(
            to=user.email,
            subject=f"Quottra · {len(pending)} nouvelle(s) alerte(s) IA",
            html=html,
        ):
            db.add_all(
                AIDelivery(user_id=user.id, month=month, company_id=cid, reason=reason)
                for cid, reason in pending
            )


def deliver():
    with SessionLocal.begin() as db:
        digest(db)


async def poll():
    while True:
        try:
            await asyncio.to_thread(deliver)
        except (SQLAlchemyError, ValueError, OSError):
            logger.exception("Échec du résumé des alertes IA")
        await asyncio.sleep(900)


@asynccontextmanager
async def lifespan(app):
    task = (
        asyncio.create_task(poll())
        if settings.email_mode == "smtp" and settings.superadmin_user_ids
        else None
    )
    try:
        yield
    finally:
        if task:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
