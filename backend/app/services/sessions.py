"""Ouverture et révocation des sessions de compte."""

import secrets
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, Request, Response, status
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.config import settings
from app.core.security import create_access_token
from app.models import AuthSession, User
from app.schemas.auth import TokenOut

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def cookie_name() -> str:
    return "__Host-quotra" if settings.environment == "prod" else "quotra-session"


def require_dashboard_origin(request: Request) -> None:
    if (settings.environment == "dev" and settings.local_dev_admin_id > 0
            and request.url.hostname in {"localhost", "127.0.0.1"}
            and request.headers.get("origin") == f"http://{request.url.hostname}:5173"):
        return
    if request.headers.get("origin") != settings.frontend_url.rstrip("/"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Origine de la requête non autorisée")


def browser_session_requested(request: Request) -> bool:
    requested = request.headers.get("x-session-mode") == "cookie"
    if requested:
        require_dashboard_origin(request)
    return requested


def open_session(
    db: Session, user: User, request: Request, response: Response, *, mfa: bool = False,
) -> TokenOut:
    browser = browser_session_requested(request)
    minutes = settings.access_token_expire_minutes
    sid = secrets.token_hex(32)
    expires_at = (datetime.now(UTC) + timedelta(minutes=minutes)).replace(tzinfo=None)
    db.add(AuthSession(id=sid, user_id=user.id, expires_at=expires_at))
    token = create_access_token(str(user.id), minutes, user.token_version or 0, two_factor_verified=mfa, session_id=sid)
    db.commit()
    if browser:
        response.set_cookie(
            cookie_name(), token, max_age=minutes * 60, httponly=True,
            secure=settings.environment == "prod", samesite="strict", path="/",
        )
        return TokenOut()
    return TokenOut(access_token=token)


def revoke_all(db: Session, user: User) -> None:
    user.token_version = (user.token_version or 0) + 1
    db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))


def clear_cookie(response: Response) -> None:
    response.delete_cookie(
        cookie_name(), secure=settings.environment == "prod", httponly=True, samesite="strict", path="/",
    )
