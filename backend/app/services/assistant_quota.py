"""Deux fenêtres glissantes MySQL par entreprise, indépendantes de l'historique."""

import math
from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import func, select

from app import database
from app.core.limits_store import bucket_key, reserve
from app.models.security_state import RateLimitBucket

WINDOWS = (("session", 50, 5 * 3600), ("period", 1000, 30 * 86400))


def limits(company_id):
    return [
        (f"assistant:{company_id}:{name}", count, seconds)
        for name, count, seconds in WINDOWS
    ]


def consume(company_id: int):
    refusal = reserve(*limits(company_id), technical_ids=True)
    if refusal:
        raise HTTPException(
            429,
            "Quota assistant atteint",
            headers={"Retry-After": str(math.ceil(refusal[1]))},
        )


def usage(company_id: int):
    keys = [bucket_key(name, technical_ids=True) for name, _, _ in limits(company_id)]
    with database.LimitSession() as session:
        now = (
            session.scalar(select(func.utc_timestamp(6)))
            .replace(tzinfo=UTC)
            .timestamp()
        )
        buckets = {
            row.key: row.hits
            for row in session.scalars(
                select(RateLimitBucket).where(RateLimitBucket.key.in_(keys))
            )
        }
    result = {}
    for key, (name, count, seconds) in zip(keys, WINDOWS, strict=True):
        hits = [t for t in buckets.get(key, []) if t > now - seconds]
        release = datetime.fromtimestamp(min(hits) + seconds, UTC) if hits else None
        result[name] = {
            "limit": count,
            "remaining": max(0, count - len(hits)),
            "nextAt": release,
        }
    return result
