from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

import app.models  # noqa: F401  (enregistre les modèles dans Base.metadata)
from app.api.v1 import (
    audit,
    auth,
    billing,
    chat,
    companies,
    conversations,
    invitations,
    leads,
    members,
    onboarding,
    pricing,
    quote_templates,
    quotes,
    stats,
    widget,
    zones,
)
from app.config import settings
from app.core.errors import install_error_handlers
from app.database import engine

# Sentry optionnel
if settings.sentry_dsn:
    try:
        import sentry_sdk

        sentry_sdk.init(dsn=settings.sentry_dsn, traces_sample_rate=0)
    except ImportError:  # pragma: no cover — sentry-sdk absent de l'environnement
        pass

app = FastAPI(title="Devis AI API", version="0.1.0")

# CORS ouvert pour le widget ; auth Bearer donc pas de credentials
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Erreurs → {"code": N} uniquement ; détail journalisé côté serveur
install_error_handlers(app)


app.include_router(auth.router)
app.include_router(companies.router)
app.include_router(billing.router)
app.include_router(quotes.router)
app.include_router(pricing.router)
app.include_router(zones.router)
app.include_router(onboarding.router)
app.include_router(quote_templates.router)
app.include_router(leads.router)
app.include_router(members.router)
app.include_router(invitations.router)
app.include_router(stats.router)
app.include_router(audit.router)
app.include_router(chat.router)
app.include_router(conversations.router)
app.include_router(widget.router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/db")
def health_db() -> dict[str, str]:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"database": "ok"}
