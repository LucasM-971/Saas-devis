"""Réservations atomiques de fenêtres glissantes, partagées par tous les workers."""

import hashlib
import hmac
from datetime import UTC, timedelta

from sqlalchemy import func, select
from sqlalchemy.dialects.mysql import insert

from app import database
from app.config import settings
from app.models.security_state import RateLimitBucket


def reserve(*limits: tuple[str, int, float], technical_ids: bool = False) -> tuple[str, float] | None:
    """Réserve un hit dans chaque fenêtre ou renvoie la première limite atteinte."""
    ordered = []
    for name, count, seconds in limits:
        if count <= 0:
            return name, seconds
        if technical_ids:
            # Identifiants internes partagés avec les relances, sans clé de signature JWT.
            key = hashlib.sha256(name.encode()).hexdigest()
        else:
            # Les adresses e-mail, IP et autres clés personnelles restent pseudonymisées.
            key = hmac.new(settings.secret_key.encode(), name.encode(), "sha256").hexdigest()
        ordered.append((key, name, count, seconds))

    with database.LimitSession.begin() as db:
        buckets = {}
        for key, *_ in sorted(ordered):
            upsert = insert(RateLimitBucket).values(key=key, hits=[], expires_at=func.utc_timestamp())
            db.execute(upsert.on_duplicate_key_update(key=upsert.inserted.key))
            buckets[key] = db.scalar(select(RateLimitBucket).where(RateLimitBucket.key == key).with_for_update())

        # Une horloge commune, après acquisition des verrous, même si les workers ont attendu.
        now = db.scalar(select(func.utc_timestamp(6)))
        timestamp = now.replace(tzinfo=UTC).timestamp()
        for key, name, count, seconds in ordered:
            bucket = buckets[key]
            hits = [value for value in bucket.hits if value > timestamp - seconds]
            if len(hits) >= count:
                # Annule aussi les créations de compteurs et les autres réservations.
                db.rollback()
                return name, min(hits) + seconds - timestamp
            bucket.hits = [*hits, timestamp]
            bucket.expires_at = now + timedelta(seconds=seconds + 1)
    return None
