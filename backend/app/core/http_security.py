"""Sécurité HTTP (RGPD art. 32) : CORS par chemin, en-têtes, taille des requêtes, Sentry."""

import json
import logging
from typing import Any

from fastapi import HTTPException
from starlette.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import code_for

logger = logging.getLogger("app.errors")

# Seules routes appelées depuis les sites tiers des artisans.
PUBLIC_API_PREFIXES = ("/api/v1/chat",)

_SECURITY_HEADERS = [
    (b"strict-transport-security", b"max-age=31536000; includeSubDomains"),
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    # API JSON : aucune ressource à charger, aucun cadre autorisé.
    (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'"),
]


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                existing = {k.lower() for k, _ in message.get("headers", [])}
                message.setdefault("headers", [])
                message["headers"] = list(message["headers"]) + [
                    (k, v) for k, v in _SECURITY_HEADERS if k not in existing
                ]
            await send(message)

        await self.app(scope, receive, send_with_headers)


class PathCORSMiddleware:
    """CORS `*` sur les préfixes publics, origine du dashboard ailleurs."""

    def __init__(
        self, app: ASGIApp, public_prefixes: tuple[str, ...], dashboard_origins: list[str]
    ) -> None:
        self.public_prefixes = public_prefixes
        common = {"allow_credentials": False, "allow_methods": ["*"], "allow_headers": ["*"]}
        self.public = CORSMiddleware(app, allow_origins=["*"], **common)
        self.private = CORSMiddleware(app, allow_origins=dashboard_origins, **common)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path = scope.get("path", "") if scope["type"] == "http" else ""
        target = self.public if path.startswith(self.public_prefixes) else self.private
        await target(scope, receive, send)


BODY_TOO_LARGE = "Requête trop volumineuse"
TOO_LARGE_STATUS = 413


class BodySizeLimitMiddleware:
    """Refuse (413) un corps de requête trop gros, avant de le lire en entier.

    Starlette n'impose aucune limite : un upload multipart est écrit sur disque en
    entier avant que la route ne contrôle sa taille. `limits` associe des préfixes
    de chemin à une taille en octets (le premier qui correspond l'emporte),
    `default` vaut pour le reste.
    """

    def __init__(
        self, app: ASGIApp, default: int, limits: tuple[tuple[str, int], ...] = ()
    ) -> None:
        self.app = app
        self.default = default
        self.limits = limits

    def limit_for(self, path: str) -> int:
        for prefix, limit in self.limits:
            if path.startswith(prefix):
                return limit
        return self.default

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = self.limit_for(scope.get("path", ""))

        # Taille annoncée : refus immédiat, sans rien lire.
        declared = _content_length(scope)
        if declared is not None and declared > limit:
            await _reject_too_large(scope, send)
            return

        # Envoi par morceaux (sans Content-Length) : on compte pendant la lecture.
        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    # Levée pendant la lecture du corps : FastAPI la rend en {"code": 90413}.
                    raise HTTPException(TOO_LARGE_STATUS, BODY_TOO_LARGE)
            return message

        await self.app(scope, limited_receive, send)


def _content_length(scope: Scope) -> int | None:
    for name, value in scope.get("headers", []):
        if name == b"content-length":
            try:
                return int(value)
            except ValueError:
                return None
    return None


async def _reject_too_large(scope: Scope, send: Send) -> None:
    code = code_for(TOO_LARGE_STATUS, BODY_TOO_LARGE)
    logger.info("error code=%s status=413 %s %s", code, scope.get("method"), scope.get("path"))
    body = json.dumps({"code": code}).encode()
    await send(
        {
            "type": "http.response.start",
            "status": TOO_LARGE_STATUS,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


_SENSITIVE_KEYS = {
    "authorization", "cookie", "password", "email", "phone", "first_name", "last_name",
    "transcript", "message", "history", "customer_email", "customer_phone", "token",
}


def _scrub(value: Any) -> Any:
    if isinstance(value, dict):
        return {
            k: "[filtré]" if str(k).lower() in _SENSITIVE_KEYS else _scrub(v)
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_scrub(v) for v in value]
    return value


# Sentry : retire corps de requête, en-têtes d'auth et variables locales sensibles.
def scrub_event(event: dict[str, Any], _hint: Any) -> dict[str, Any]:
    request = event.get("request") or {}
    request.pop("data", None)
    request.pop("cookies", None)
    if isinstance(request.get("headers"), dict):
        request["headers"] = _scrub(request["headers"])
    event.pop("user", None)
    for exc in (event.get("exception") or {}).get("values", []) or []:
        for frame in (exc.get("stacktrace") or {}).get("frames", []) or []:
            if "vars" in frame:
                frame["vars"] = _scrub(frame["vars"])
    return event
