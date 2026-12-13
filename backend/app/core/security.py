import base64
import hashlib
import hmac
import time
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.config import settings

ALGORITHM = "HS256"
_PASSWORDS = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)


def hash_password(password: str) -> str:
    return _PASSWORDS.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    if len(password) > 128:
        return False
    try:
        if password_hash.startswith("$argon2"):
            return _PASSWORDS.verify(password_hash, password)
        raw = password.encode("utf-8")
        # Un suffixe ignoré par l'ancien hachage ne peut être confirmé. Utiliser le reset.
        return len(raw) <= 72 and bcrypt.checkpw(raw, password_hash.encode("utf-8"))
    except (ValueError, InvalidHashError, VerificationError):
        return False


def password_upgrade_needed(password: str, password_hash: str) -> bool:
    if password_hash.startswith("$argon2"):
        return _PASSWORDS.check_needs_rehash(password_hash)
    # Un ancien suffixe ignoré par bcrypt ne peut être confirmé qu'au renouvellement.
    return len(password.encode("utf-8")) <= 72


# `ver` = users.token_version : l'incrémenter révoque tous les jetons de l'utilisateur.
def create_access_token(
    subject: str, expires_minutes: int | None = None, version: int = 0, *,
    two_factor_verified: bool = False, session_id: str | None = None,
) -> str:
    minutes = expires_minutes or settings.access_token_expire_minutes
    now = datetime.now(timezone.utc)
    payload = {
        "sub": subject,
        "ver": version,
        "mfa": two_factor_verified,
        "iat": now,
        "exp": now + timedelta(minutes=minutes),
    }
    if session_id is not None:
        payload["sid"] = session_id
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


# Renvoie le subject (id user) du token, ou None si invalide/expiré.
def access_token_claims(token: str) -> dict | None:
    try:
        return jwt.decode(
            token, settings.secret_key, algorithms=[ALGORITHM], options={"require": ["sub", "exp"]}
        )
    except jwt.PyJWTError:
        return None


def decode_token(token: str) -> str | None:
    return (access_token_claims(token) or {}).get("sub")


# Version de session portée par le jeton (0 pour les jetons antérieurs).
def token_version(token: str) -> int:
    claims = access_token_claims(token)
    if claims is None:
        return -1
    ver = claims.get("ver", 0)
    return ver if isinstance(ver, int) else -1


# ─── Vérification d'adresse e-mail ────────────────────────────────────────────
# Jeton « id.expiration.signature » signé par HMAC avec une clé dérivée : il ne vaut
# jamais comme jeton de session, et il devient invalide si l'e-mail du compte change.
EMAIL_TOKEN_TTL_SECONDS = 48 * 3600


def _email_signature(user_id: int, expires: int, email: str) -> str:
    key = hashlib.sha256(f"{settings.secret_key}:verification-email".encode()).digest()
    message = f"{user_id}.{expires}.{email.strip().lower()}".encode()
    digest = hmac.new(key, message, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def create_email_verification_token(user_id: int, email: str) -> str:
    expires = int(time.time()) + EMAIL_TOKEN_TTL_SECONDS
    return f"{user_id}.{expires}.{_email_signature(user_id, expires, email)}"


# Id utilisateur du jeton s'il n'est pas expiré, sinon None (signature vérifiée ensuite).
def email_token_user_id(token: str) -> int | None:
    parts = token.split(".")
    if len(parts) != 3:
        return None
    try:
        user_id, expires = int(parts[0]), int(parts[1])
    except ValueError:
        return None
    return user_id if expires >= time.time() else None


def email_token_matches(token: str, email: str) -> bool:
    user_id, expires, signature = token.split(".")
    expected = _email_signature(int(user_id), int(expires), email)
    return hmac.compare_digest(expected, signature)
