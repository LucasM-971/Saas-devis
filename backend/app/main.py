from fastapi import FastAPI
from sqlalchemy import text

import app.models
from app.api.v1 import (
    admin,
    admin_finance,
    assistant,
    audit,
    auth,
    beta,
    billing,
    chat,
    companies,
    contact,
    conversations,
    invitations,
    invoice_payments_online,
    invoices,
    leads,
    members,
    onboarding,
    pricing,
    public_quotes,
    push,
    quote_templates,
    quotes,
    recurring_invoices,
    stats,
    widget,
    zones,
)
from app.config import settings
from app.core.errors import install_error_handlers
from app.core.http_security import (
    PUBLIC_API_PREFIXES,
    BodySizeLimitMiddleware,
    PathCORSMiddleware,
    SecurityHeadersMiddleware,
    scrub_event,
)
from app.database import engine
from app.services.ai_notifications import lifespan

# Sentry optionnel
if settings.sentry_dsn:
    try:
        import sentry_sdk

        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            traces_sample_rate=0,
            send_default_pii=False,
            include_local_variables=False,
            before_send=scrub_event,
        )
    except ImportError:  # pragma: no cover — sentry-sdk absent de l'environnement
        pass


# Swagger, ReDoc et schéma OpenAPI en dev seulement : en prod, ils donneraient à
# n'importe qui la carte complète de l'API (routes, paramètres, schémas).
def docs_urls(environment: str) -> dict[str, None]:
    if environment == "prod":
        return {"docs_url": None, "redoc_url": None, "openapi_url": None}
    return {}


app = FastAPI(lifespan=lifespan,title="Quottra API", version="0.1.0", **docs_urls(settings.environment))

MIB = 1024 * 1024
# Taille des requêtes : 2 Mio par défaut ; plus pour les modèles de devis (logo et fond
# en data URL, 10 M caractères au plus) et pour l'import de fichier. Ajoutée avant le
# CORS (donc à l'intérieur) pour que le navigateur puisse lire la réponse 413.
app.add_middleware(
    BodySizeLimitMiddleware,
    default=2 * MIB,
    limits=(
        ("/api/v1/admin/entries/", 5 * MIB),
        (quote_templates.router.prefix, 12 * MIB),
        (f"{quotes.router.prefix}/preview-pdf", 12 * MIB),
        (f"{quotes.router.prefix}/import", quotes.MAX_IMPORT_BYTES + MIB // 4),
        (f"{invoices.router.prefix}/archive/", invoices.MAX_ARCHIVE_BYTES + MIB // 4),
        ("/api/v1/chat/photo", 5 * MIB + MIB // 4),
        (contact.router.prefix, contact.MAX_ATTACHMENTS_BYTES + MIB // 4),
    ),
)

# CORS : ouvert uniquement pour le chat public (widget sur les sites des artisans),
# restreint au dashboard pour le reste de l'API.
app.add_middleware(
    PathCORSMiddleware,
    public_prefixes=PUBLIC_API_PREFIXES,
    dashboard_origins=[settings.frontend_url.rstrip("/")],
)
app.add_middleware(SecurityHeadersMiddleware)

# Erreurs → {"code": N} uniquement ; détail journalisé côté serveur
install_error_handlers(app)


app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(admin_finance.router)
app.include_router(companies.router)
app.include_router(billing.router)
app.include_router(quotes.router)
app.include_router(public_quotes.router)
app.include_router(push.router)
app.include_router(invoices.router)
app.include_router(recurring_invoices.router)
app.include_router(invoice_payments_online.router)
app.include_router(invoice_payments_online.links_router)
app.include_router(invoice_payments_online.public_router)
app.include_router(pricing.router)
app.include_router(zones.router)
app.include_router(onboarding.router)
app.include_router(beta.router)  # programme bêta (amovible)
app.include_router(quote_templates.router)
app.include_router(leads.router)
app.include_router(members.router)
app.include_router(invitations.router)
app.include_router(stats.router)
app.include_router(assistant.router)
app.include_router(audit.router)
app.include_router(chat.router)
app.include_router(conversations.router)
app.include_router(widget.router)
app.include_router(contact.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/db")
def health_db() -> dict[str, str]:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"database": "ok"}
