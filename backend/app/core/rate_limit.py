"""Fenêtres glissantes, partagées via MySQL en production."""

import hashlib
import math
import threading
import time
from collections import defaultdict, deque
from contextlib import ExitStack, contextmanager

from fastapi import HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.engine import Connection
from sqlalchemy.orm import Session

from app.config import settings
from app.core.limits_store import reserve
from app.services.ai_limits import enforce, enforced_policy
from app.services.ai_meter import meter

# Au-delà, purge des clés expirées
_MAX_TRACKED_KEYS = 10_000


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: float, namespace: str = "") -> None:
        self.limit = limit
        self.window = window_seconds
        self.namespace = namespace
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        # Endpoints sync exécutés en threadpool
        self._lock = threading.Lock()

    # None si autorisé, sinon le délai avant réessai (secondes).
    def hit(self, key: str, now: float | None = None) -> float | None:
        if now is None:
            now = time.monotonic()
        with self._lock:
            if self.limit <= 0:
                return self.window
            hits = self._hits[key]
            while hits and now - hits[0] > self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return self.window - (now - hits[0])
            hits.append(now)
            if len(self._hits) > _MAX_TRACKED_KEYS:
                self._sweep(now)
            return None

    def _sweep(self, now: float) -> None:
        expired = [
            key for key, hits in self._hits.items() if not hits or now - hits[-1] > self.window
        ]
        for key in expired:
            del self._hits[key]

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


# Limiteurs par usage (scopes distincts : un abus du chat ne bloque pas le login).
CHAT_MESSAGE_LIMITER = SlidingWindowLimiter(20, 60, "chat-message")
CHAT_QUOTE_LIMITER = SlidingWindowLimiter(5, 60, "chat-quote")
CHAT_SESSION_LIMITER = SlidingWindowLimiter(300, 24 * 3600, "chat-session")
AUTH_LIMITER = SlidingWindowLimiter(10, 60, "auth")
DOCUMENT_WRITE_LIMITER = SlidingWindowLimiter(5, 300, "document-write")
TWO_FACTOR_EMAIL_LIMITER = SlidingWindowLimiter(5, 600, "two-factor")
# Photos du chantier par IP et par entreprise sur 24 h, toutes conversations confondues.
CHAT_PHOTO_LIMITER = SlidingWindowLimiter(10, 60, "chat-photo")
CHAT_PHOTO_COMPANY_DAILY_LIMITER = SlidingWindowLimiter(300, 24 * 3600, "photo-company")
# Appels IA déclenchés depuis le dashboard : par utilisateur connecté.
QUOTE_PDF_LIMITER = SlidingWindowLimiter(60, 60, "quote-pdf")
PREVIEW_LIMITER = SlidingWindowLimiter(20, 60, "preview")
IMPORT_LIMITER = SlidingWindowLimiter(10, 60, "import")
# Pages publiques de réponse au devis (par IP).
PUBLIC_QUOTE_LIMITER = SlidingWindowLimiter(30, 60, "public-quote")
PUBLIC_QUOTE_CODE_LIMITER = SlidingWindowLimiter(3, 15 * 60, "public-quote-code")
# Page publique de paiement d'une facture (consultation et création du paiement).
PUBLIC_PAY_LIMITER = SlidingWindowLimiter(20, 60, "public-pay")
# Renvoi de l'e-mail de vérification : par utilisateur.
VERIFY_EMAIL_LIMITER = SlidingWindowLimiter(3, 3600, "verify-email")
RESET_EMAIL_LIMITER = SlidingWindowLimiter(3, 3600, "reset-email")
# Formulaire de contact : par utilisateur.
CONTACT_LIMITER = SlidingWindowLimiter(5, 3600, "contact")
# Tous les appels IA d'une entreprise, sur 24 h glissantes.
LLM_COMPANY_DAILY_LIMITER = SlidingWindowLimiter(
    settings.llm_daily_calls_per_company, 24 * 3600, "llm-company"
)
LLM_GLOBAL_DAILY_LIMITER = SlidingWindowLimiter(settings.llm_daily_calls_global, 24 * 3600, "llm-global")


def _shared() -> bool:
    return settings.environment == "prod" or settings.rate_limit_storage == "mysql"


def _client_ip(request: Request) -> str:
    # X-Forwarded-For seulement si TRUST_PROXY_HEADERS
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# Applique un limiteur à une clé donnée (IP, utilisateur, entreprise) ; 429 si dépassé.
def check_rate_limit(limiter: SlidingWindowLimiter, key: str) -> None:
    if not settings.rate_limit_enabled:
        return
    if _shared():
        decision = reserve((f"{limiter.namespace}:{key}", limiter.limit, limiter.window))
        retry_after = decision[1] if decision else None
    else:
        retry_after = limiter.hit(key)
    _raise_limit(retry_after)


def _raise_limit(retry_after: float | None) -> None:
    if retry_after is not None:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Trop de requêtes. Réessayez dans quelques instants.",
            headers={"Retry-After": str(max(1, math.ceil(retry_after)))},
        )


@contextmanager
def _mysql_slot(connection: Connection, scope: str, capacity: int):
    """Un verrou par place, sans attente. La déconnexion MySQL libère les verrous."""
    for index in range(capacity):
        source = f"quotra:{connection.engine.url.database}:llm:{scope}:{index}"
        key = hashlib.sha256(source.encode()).hexdigest()
        if connection.scalar(select(func.get_lock(key, 0))) == 1:
            try:
                yield
            finally:
                try:
                    connection.scalar(select(func.release_lock(key)))
                except Exception:
                    # Une connexion au statut incertain ne doit pas revenir dans le pool.
                    connection.invalidate()
                    raise
            return
    _raise_limit(2)


@contextmanager
def llm_capacity(db: Session, company_id: int, feature: str = "Autre"):
    """Encadre l'appel fournisseur. Ne pas terminer la transaction dans ce bloc."""
    with ExitStack() as stack:
        if settings.rate_limit_enabled and _shared():
            connection = db.connection()
            stack.enter_context(_mysql_slot(connection, f"company:{company_id}", settings.llm_max_concurrent_per_company))
            stack.enter_context(_mysql_slot(connection, "global", settings.llm_max_concurrent_global))
        policy = enforced_policy(company_id)
        if policy:
            # Empêche deux appels simultanés de franchir ensemble le plafond.
            # La mesure est validée séparément avant libération du verrou.
            stack.enter_context(_mysql_slot(db.connection(), f"monthly:{company_id}", 1))
            enforce(company_id,policy)
        check_llm_budget(company_id)
        with meter(company_id, feature):
            yield


# Plafond quotidien partagé, réservé après obtention des places disponibles.
def check_llm_budget(company_id: int) -> None:
    if not settings.rate_limit_enabled:
        return
    if _shared():
        decision = reserve(
            (f"llm-company:{company_id}", settings.llm_daily_calls_per_company, 86400),
            ("llm-global", settings.llm_daily_calls_global, 86400),
        )
        _raise_limit(decision[1] if decision else None)
    else:
        check_rate_limit(LLM_COMPANY_DAILY_LIMITER, f"company:{company_id}")
        check_rate_limit(LLM_GLOBAL_DAILY_LIMITER, "global")


# Fabrique une dépendance FastAPI qui applique le limiteur donné, par IP.
def rate_limited(limiter: SlidingWindowLimiter):
    def dependency(request: Request) -> None:
        check_rate_limit(limiter, _client_ip(request))

    return dependency


def reset_all_limiters() -> None:
    for limiter in (
        CHAT_MESSAGE_LIMITER,
        CHAT_QUOTE_LIMITER,
        CHAT_SESSION_LIMITER,
        CHAT_PHOTO_LIMITER,
        CHAT_PHOTO_COMPANY_DAILY_LIMITER,
        AUTH_LIMITER,
        DOCUMENT_WRITE_LIMITER,
        TWO_FACTOR_EMAIL_LIMITER,
        QUOTE_PDF_LIMITER,
        PREVIEW_LIMITER,
        IMPORT_LIMITER,
        PUBLIC_QUOTE_LIMITER,
        PUBLIC_QUOTE_CODE_LIMITER,
        PUBLIC_PAY_LIMITER,
        VERIFY_EMAIL_LIMITER,
        RESET_EMAIL_LIMITER,
        LLM_COMPANY_DAILY_LIMITER,
        LLM_GLOBAL_DAILY_LIMITER,
    ):
        limiter.reset()
