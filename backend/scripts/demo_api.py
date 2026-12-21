"""Entrée de démonstration isolée, sans widget, paiement ni tâche de fond."""
import re

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.api.v1 import auth, companies, leads, quotes, stats
from app.config import settings
from app.database import engine
from scripts.disposable import require_disposable


def create_demo():
    if settings.environment != "demo" or settings.email_mode != "console":
        raise RuntimeError("Démo isolée et courriels simulés requis")
    with engine.connect() as connection:
        require_disposable(connection, "demo")

    demo = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    reads = {
        "/api/v1/auth/me", "/api/v1/companies/current", "/api/v1/stats",
        "/api/v1/quotes", "/api/v1/leads", "/api/v1/quotes/page", "/api/v1/leads/page",
    }

    @demo.middleware("http")
    async def restrict(request: Request, call_next):
        path = request.url.path
        if request.method == "GET" and (path in reads or re.fullmatch(r"/api/v1/quotes/[0-9]+", path)):
            return await call_next(request)
        if request.method == "POST" and path in {"/api/v1/auth/login", "/api/v1/auth/logout"}:
            return await call_next(request)
        return JSONResponse({"detail": "Indisponible en démonstration"}, status_code=403)

    for module in (auth, companies, leads, quotes, stats):
        demo.include_router(module.router)
    return demo
