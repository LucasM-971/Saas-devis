"""Comptabilise les tentatives SMTP avant l'envoi, y compris les échecs."""

from fastapi import HTTPException, status

from app.config import settings
from app.core.limits_store import reserve

_DAY = 86400


def reserve_email(
    company_id: int, *, invitations: bool = False, idempotency_key: str | None = None,
) -> None:
    if invitations:
        scope, limit = "invitation", settings.daily_invitations_per_company
    else:
        scope, limit = "client", settings.daily_quote_emails_per_company
    limits = [(f"email:{scope}:{company_id}", limit, _DAY)]
    unique = f"email-retry:{scope}:{company_id}:{idempotency_key}" if idempotency_key else None
    if unique is not None:
        limits.insert(0, (unique, 1, _DAY))
    result = reserve(*limits, technical_ids=True)
    if result is None:
        return
    if result[0] == unique:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cet envoi est déjà pris en charge")
    raise HTTPException(
        status.HTTP_429_TOO_MANY_REQUESTS,
        "Limite quotidienne d'envois atteinte : réessayez demain ou contactez le support.",
    )
