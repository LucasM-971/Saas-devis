"""Droits de reprise signés, propres à une entreprise et à une conversation."""

import hashlib
import hmac
import secrets
import time
import uuid

from app.config import settings

SESSION_TTL = 8 * 3600


def session_proof(public_id: str, uid: str, expires_at: int) -> str:
    value = f"quotra-chat-session:{public_id}:{uid}:{expires_at}".encode()
    signature = hmac.new(settings.secret_key.encode(), value, hashlib.sha256).hexdigest()
    return f"{expires_at}.{signature}"


def new_session(public_id: str) -> tuple[str, str]:
    uid = str(uuid.uuid4())
    return uid, session_proof(public_id, uid, int(time.time()) + SESSION_TTL)


def valid_session(public_id: str, uid: str, token: str | None) -> bool:
    if not token or not token.isascii():
        return False
    try:
        expires_at = int(token.partition(".")[0])
    except ValueError:
        return False
    return expires_at > time.time() and secrets.compare_digest(
        session_proof(public_id, uid, expires_at), token,
    )
