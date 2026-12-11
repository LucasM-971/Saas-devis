"""Plafonds d'e-mails par entreprise sur 24 h glissantes (anti-spam).

Comptés en base : ils survivent aux redémarrages et valent pour tous les workers.
"""

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Invitation, Invoice, Quote

_WINDOW = timedelta(hours=24)
_MESSAGE = "Limite quotidienne d'envois atteinte : réessayez demain ou contactez le support."


def _since() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None) - _WINDOW


def assert_quote_send_cap(db: Session, company_id: int) -> None:
    sent = db.scalar(
        select(func.count())
        .select_from(Quote)
        .where(Quote.company_id == company_id, Quote.sent_at >= _since())
    ) or 0
    # Les factures partagent le plafond des devis : même canal d'envoi vers les clients.
    sent += db.scalar(
        select(func.count())
        .select_from(Invoice)
        .where(Invoice.company_id == company_id, Invoice.sent_at >= _since())
    ) or 0
    if sent >= settings.daily_quote_emails_per_company:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, _MESSAGE)


def assert_invitation_cap(db: Session, company_id: int) -> None:
    created = db.scalar(
        select(func.count())
        .select_from(Invitation)
        .where(Invitation.company_id == company_id, Invitation.created_at >= _since())
    ) or 0
    if created >= settings.daily_invitations_per_company:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, _MESSAGE)
