"""Durée de validité et secrets des liens de devis."""

import hashlib
import secrets
from datetime import UTC, date, datetime, time, timedelta

from app.models import Quote

LINK_TTL = timedelta(days=30)


def utc_now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def valid_until(quote: Quote) -> date:
    return quote.valid_until or quote.created_at.date() + LINK_TTL


def is_link_active(quote: Quote, now: datetime) -> bool:
    return (
        quote.status == "sent"
        and quote.public_token_hash is not None
        and quote.public_token_expires_at is not None
        and quote.public_token_expires_at > now
        and valid_until(quote) >= now.date()
    )


def issue_link(quote: Quote, now: datetime) -> str:
    token = secrets.token_urlsafe(32)
    deadline = datetime.combine(valid_until(quote) + timedelta(days=1), time.min)
    quote.public_token = None
    quote.public_token_hash = digest(token)
    quote.public_token_expires_at = min(now + LINK_TTL, deadline)
    quote.public_decision_hash = None
    quote.public_decision_expires_at = None
    return token


def revoke_link(quote: Quote) -> None:
    quote.public_token = None
    quote.public_token_hash = None
    quote.public_token_expires_at = None
    quote.public_decision_hash = None
    quote.public_decision_expires_at = None
