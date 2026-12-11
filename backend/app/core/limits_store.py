"""Réservations atomiques de fenêtres glissantes, partagées par tous les workers."""

import hmac
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert

from app import database
from app.config import settings
from app.models.security_state import RateLimitBucket


def reserve(*limits: tuple[str, int, float]) -> tuple[str, float] | None:
    """Réserve un hit dans chaque fenêtre ou renvoie la première limite atteinte."""
    ordered = []
    now = datetime.now(UTC)
    timestamp = now.timestamp()
    for name, count, seconds in limits:
        if count <= 0:
            return name, seconds
        key = hmac.new(settings.secret_key.encode(), name.encode(), "sha256").hexdigest()
        ordered.append((key, name, count, seconds))

    with database.LimitSession.begin() as db:
        updates = []
        for key, name, count, seconds in sorted(ordered):
            expiry = (now + timedelta(seconds=seconds)).replace(tzinfo=None)
            upsert = insert(RateLimitBucket).values(key=key, hits=[], expires_at=expiry)
            db.execute(upsert.on_duplicate_key_update(key=upsert.inserted.key))
            bucket = db.scalar(select(RateLimitBucket).where(RateLimitBucket.key == key).with_for_update())
            hits = [value for value in bucket.hits if value > timestamp - seconds]
            if len(hits) >= count:
                # Aucun hit n'a encore été ajouté, y compris dans les autres fenêtres.
                return name, hits[0] + seconds - timestamp
            updates.append((bucket, [*hits, timestamp], expiry))
        for bucket, hits, expiry in updates:
            bucket.hits = hits
            bucket.expires_at = expiry
    return None
