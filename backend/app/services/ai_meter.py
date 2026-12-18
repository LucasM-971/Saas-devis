"""Mesure des réponses fournisseur sans stocker les échanges."""

import logging
import re
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert

from app import database
from app.models import AIUsage, ExchangeRate

log = logging.getLogger(__name__)
_scope = ContextVar("ai_usage_scope", default=None)
ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"


@contextmanager
def meter(company_id: int, feature: str):
    token = _scope.set((company_id, feature))
    try:
        yield
    finally:
        _scope.reset(token)


def update_exchange_rate():
    response = httpx.get(ECB, timeout=8)
    response.raise_for_status()
    day = date.fromisoformat(re.search(r"""time=['"]([0-9-]+)['"]""", response.text)[1])
    rate = Decimal(
        re.search(r"""currency=['"]USD['"]\s+rate=['"]([0-9.]+)['"]""", response.text)[
            1
        ]
    )
    if not Decimal("0.1") < rate < 10 or day > datetime.now(UTC).date():
        raise ValueError("Cours BCE invalide")
    with database.SessionLocal.begin() as db:
        stmt = insert(ExchangeRate).values(day=day, usd_per_euro=rate)
        db.execute(stmt.on_duplicate_key_update(day=ExchangeRate.day))


def field(obj, name, default=None):
    return (
        obj.get(name, default) if isinstance(obj, dict) else getattr(obj, name, default)
    )


def counters(provider, usage):
    # Entrée hors cache, sortie (raisonnement inclus), lecture, écriture.
    keys = {
        "anthropic": ("input_tokens", "output_tokens"),
        "gemini": ("promptTokenCount", "candidatesTokenCount"),
        "mistral": ("prompt_tokens", "completion_tokens"),
        "ollama": ("prompt_eval_count", "eval_count"),
    }
    incoming, outgoing = (field(usage, key) for key in keys[provider])
    if type(incoming) is not int or type(outgoing) is not int:
        return None
    read = write = 0
    if provider == "anthropic":
        read = field(usage, "cache_read_input_tokens") or 0
        write = field(usage, "cache_creation_input_tokens") or 0
    elif provider == "gemini":
        read = field(usage, "cachedContentTokenCount") or 0
        incoming -= read
        outgoing += field(usage, "thoughtsTokenCount") or 0
    elif provider == "mistral":
        read = (
            field(usage, "cached_tokens")
            or field(field(usage, "prompt_tokens_details"), "cached_tokens")
            or 0
        )
        incoming -= read
    values = (incoming, outgoing, read, write)
    return values if all(type(n) is int and 0 <= n < 2**31 for n in values) else None


def price_usd(provider, model, values):
    """Tarifs standard USD par million de tokens. Cache Anthropic éphémère 5 min."""
    incoming, _, read, write = values
    if provider == "ollama":
        return Decimal(0)
    if provider == "anthropic" and re.fullmatch(r"claude-haiku-5-5(-\d{8})?", model):
        rates = (
            ("0.10", "0.50", "0.01", "0.125")
            if incoming + read + write <= 100000
            else ("0.50", "2.50", "0.05", "0.625")
        )
    elif provider == "gemini" and model == "gemini-2.5-flash":
        rates = ("0.30", "2.50", "0.03", "0")
    elif (
        provider == "mistral"
        and model
        in {"mistral-small-2603", "mistral-small-4-0-26-03", "mistral-small-latest"}
        and not read
    ):
        rates = ("0.15", "0.60", "0", "0")
    else:
        return None
    return (
        sum(n * Decimal(rate) for n, rate in zip(values, rates, strict=True)) / 1000000
    )


def record(provider, model, usage):
    scope = _scope.get()
    if not scope:
        return
    company_id, feature = scope
    now = datetime.now(UTC).replace(tzinfo=None)
    try:
        values = counters(provider, usage)
        usd = price_usd(provider, model, values) if values else None
        incoming, outgoing, read, write = values or (0, 0, 0, 0)
        with database.LimitSession.begin() as db:
            fx = db.scalar(
                select(ExchangeRate)
                .where(ExchangeRate.day <= now.date())
                .order_by(ExchangeRate.day.desc())
                .limit(1)
            )
            eur = (
                usd / fx.usd_per_euro
                if fx and usd is not None
                else (Decimal(0) if usd == 0 else None)
            )
            db.add(
                AIUsage(
                    company_id=company_id,
                    feature=feature,
                    recorded_at=now,
                    model=model[:160],
                    provider=provider,
                    measured=values is not None,
                    input_tokens=incoming,
                    output_tokens=outgoing,
                    cache_read=read,
                    cache_write=write,
                    cost_usd=usd,
                    cost_eur=eur,
                    fx_day=fx.day if fx else None,
                )
            )
    except Exception as exc:  # noqa: BLE001 - mesure auxiliaire, sans interruption du service
        # Pas de corps de réponse ou de données utilisateur dans les logs.
        log.error(
            "Mesure IA indisponible (%s, entreprise %s, %s)",
            provider,
            company_id,
            type(exc).__name__,
        )
