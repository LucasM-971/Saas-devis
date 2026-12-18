"""Outils de trésorerie réservés aux administrateurs de la plateforme."""

import csv
import hashlib
import io
import re
import unicodedata
from datetime import date as Day
from datetime import datetime
from decimal import Decimal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, delete, func, select
from sqlalchemy.dialects.mysql import insert

from app.api.deps import DbSession
from app.api.v1.admin import Superadmin
from app.config import settings
from app.models import (
    AIPlanPolicy,
    AIRecipient,
    AIUsage,
    Company,
    ExchangeRate,
    PlatformEntry,
)
from app.models.platform_entry import CostRule, FinanceSettings
from app.services import ai_limits
from app.services.ai_notifications import available
from app.services.platform_finance import dashboard, generate, shift, today

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])
MAX = 999_999_999_999


class Assignment(BaseModel):
    companyId: int | None = Field(default=None, gt=0)


class Rule(Assignment):
    model_config = ConfigDict(str_strip_whitespace=True)
    label: str = Field(min_length=1, max_length=160)
    category: str = Field(min_length=1, max_length=60)
    start: Day
    end: Day | None = None
    amountCents: int = Field(strict=True, gt=0, le=MAX)
    vatCents: int = Field(strict=True, ge=0)


class Preferences(BaseModel):
    goalCents: int = Field(strict=True, ge=0, le=MAX)
    openingCents: int = Field(strict=True, ge=-MAX, le=MAX)


def check_company(db, key):
    if key and not db.get(Company, key):
        raise HTTPException(404, "Entreprise introuvable")


@router.get("/finance")
def finance(year: int, db: DbSession, _: Superadmin):
    if not 2000 <= year <= 2100:
        raise HTTPException(422, "Année invalide")
    return dashboard(db, year, today()) | {
        "stripeReady": bool(
            settings.stripe_secret_key and settings.stripe_webhook_secret
        )
    }


@router.post("/settings", status_code=204)
def save_settings(payload: Preferences, db: DbSession, _: Superadmin):
    db.merge(
        FinanceSettings(id=1, goal=payload.goalCents, opening=payload.openingCents)
    )
    db.commit()


@router.post("/rules", status_code=201)
def add_rule(payload: Rule, db: DbSession, admin: Superadmin):
    check_company(db, payload.companyId)
    if (
        payload.vatCents > payload.amountCents
        or not shift(today(), -60) <= payload.start <= Day(2100, 12, 31)
        or (payload.end and not payload.start <= payload.end <= Day(2100, 12, 31))
    ):
        raise HTTPException(422, "Dates ou TVA invalides")
    rule = CostRule(
        label=payload.label,
        category=payload.category,
        amount_cents=payload.amountCents,
        vat_cents=payload.vatCents,
        start=payload.start,
        end=payload.end,
        created_by=admin.id,
        company_id=payload.companyId,
    )
    db.add(rule)
    db.flush()
    generate(db, today())
    db.commit()
    return {"id": rule.id}


@router.post("/rules/{rule_id}/stop", status_code=204)
def stop(rule_id: int, db: DbSession, _: Superadmin):
    rule = db.get(CostRule, rule_id, with_for_update=True)
    if not rule:
        raise HTTPException(404, "Règle introuvable")
    rule.stopped = True
    db.commit()


def entry(db, key):
    row = db.get(PlatformEntry, key, with_for_update=True)
    if not row:
        raise HTTPException(404, "Écriture introuvable")
    return row


@router.post("/entries/{entry_id}/company", status_code=204)
def assign(entry_id: int, payload: Assignment, db: DbSession, _: Superadmin):
    check_company(db, payload.companyId)
    row = entry(db, entry_id)
    row.company_id = payload.companyId
    db.commit()


@router.post("/entries/{entry_id}/receipt", status_code=204)
def attach(entry_id: int, file: UploadFile, db: DbSession, _: Superadmin):
    data = file.file.read(4 * 1024**2 + 1)
    if len(data) > 4 * 1024**2:
        raise HTTPException(413, "Justificatif trop volumineux")
    ext = next(
        (
            ext
            for magic, ext in [
                (b"%PDF-", ".pdf"),
                (b"\xff\xd8\xff", ".jpg"),
                (b"\x89PNG\r\n\x1a\n", ".png"),
            ]
            if data.startswith(magic)
        ),
        None,
    )
    if not ext:
        raise HTTPException(422, "Format non pris en charge")
    row = entry(db, entry_id)
    if row.receipt:
        raise HTTPException(409, "Justificatif déjà présent")
    stem = (file.filename or "justificatif").rsplit(".", 1)[0]
    row.receipt = (re.sub(r"[^\w -]", "_", stem)[:160].strip() or "justificatif") + ext
    row.receipt_data = data
    db.commit()


@router.get("/entries/{entry_id}/receipt")
def download(entry_id: int, db: DbSession, _: Superadmin):
    row = db.get(PlatformEntry, entry_id)
    if not row or not row.receipt:
        raise HTTPException(404, "Justificatif absent")
    return Response(
        row.receipt_data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": "attachment; filename*=UTF-8''" + quote(row.receipt),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


class Movement(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    date: Day = Field(ge=Day(2000, 1, 1), le=Day(2100, 12, 31))
    label: str = Field(min_length=1, max_length=160)
    amountCents: int = Field(strict=True, ge=-MAX, le=MAX)
    reference: str = Field(default="", max_length=100)
    category: str = Field(default="Banque", min_length=1, max_length=60)

    vatCents: int = Field(default=0, strict=True, ge=0)

    def fingerprint(self):
        value = [
            self.date.isoformat(),
            self.label.casefold(),
            self.amountCents,
            self.reference.casefold(),
        ]
        return "bank:" + hashlib.sha256(repr(value).encode()).hexdigest()


class Batch(BaseModel):
    rows: list[Movement] = Field(min_length=1, max_length=1000)


def normalize(value):
    return (
        unicodedata.normalize("NFKD", value.strip().lower())
        .encode("ascii", "ignore")
        .decode()
    )


def suggest_category(label):
    normalized = normalize(label)
    for category, pattern in (
        ("IA", r"openai|chatgpt|anthropic|claude|mistral ai|elevenlabs|gemini"),
        (
            "Hébergement",
            r"ovh|scaleway|hetzner|digitalocean|cloudflare|aws|vercel|netlify|google cloud",
        ),
        ("Abonnements", r"github|notion|figma|adobe|abonnement|subscription"),
        ("Frais bancaires", r"commission bancaire|frais bancaires"),
    ):
        if re.search(r"\b(?:" + pattern + r")\b", normalized):
            return category
    return "Banque"


def parse_csv(file):
    raw = file.file.read(1_048_577)
    if len(raw) > 1_048_576:
        raise HTTPException(413, "CSV trop volumineux")
    try:
        text = raw.decode("utf-8-sig")
        reader = csv.DictReader(
            io.StringIO(text),
            delimiter=";" if ";" in text.partition("\n")[0] else ",",
            strict=True,
        )
        reader.fieldnames = [normalize(h) for h in reader.fieldnames or []]
        rows = []
        for record in reader:
            day = record["date"].strip()
            amount = "".join(record["montant"].replace("€", "").split()).replace(
                ",", "."
            )
            if (
                not re.fullmatch(r"[+-]?\d{1,10}(?:\.\d{1,2})?", amount)
                or len(rows) >= 1000
                or None in record
            ):
                raise ValueError
            cents = int(Decimal(amount) * 100)
            if not cents:
                raise ValueError
            rows.append(
                Movement(
                    date=datetime.strptime(day, "%d/%m/%Y").date()
                    if "/" in day
                    else Day.fromisoformat(day),
                    amountCents=cents,
                    label=record["libelle"],
                    category=suggest_category(record["libelle"]),
                    reference=record.get("reference") or "",
                )
            )
        if not rows:
            raise ValueError
        return rows
    except (ValueError, KeyError, AttributeError, csv.Error):
        raise HTTPException(422, "CSV invalide") from None


@router.post("/bank/preview")
def preview(file: UploadFile, db: DbSession, _: Superadmin):
    rows = parse_csv(file)
    seen = set(
        db.scalars(
            select(PlatformEntry.external_key).where(
                PlatformEntry.external_key.in_([r.fingerprint() for r in rows])
            )
        )
    )
    existing = {
        (e.booked_on, e.amount_cents if e.kind == "income" else -e.amount_cents)
        for e in db.scalars(
            select(PlatformEntry).where(
                PlatformEntry.booked_on.in_([r.date for r in rows]),
                PlatformEntry.cancelled_at.is_(None),
            )
        )
    }
    result = []
    for r in rows:
        key = r.fingerprint()
        result.append(
            dict(
                **r.model_dump(),
                key=key,
                duplicate=key in seen,
                suspect=(r.date, r.amountCents) in existing
                or "stripe" in r.label.casefold(),
            )
        )
        seen.add(key)
    return {"rows": result}


@router.post("/bank/import")
def import_bank(batch: Batch, db: DbSession, admin: Superadmin):
    imported = 0
    for r in batch.rows:
        if not r.amountCents or r.vatCents > abs(r.amountCents):
            raise HTTPException(422, "Montant ou TVA invalide")
        stmt = insert(PlatformEntry).values(
            booked_on=r.date,
            kind="income" if r.amountCents > 0 else "expense",
            label=r.label,
            category=r.category,
            reference=r.reference,
            amount_cents=abs(r.amountCents),
            vat_cents=r.vatCents,
            source="bank",
            created_by=admin.id,
            external_key=r.fingerprint(),
        )
        # IGNORE limité aux lignes entièrement validées, clé de mouvement unique en base.
        imported += db.execute(stmt.prefix_with("IGNORE")).rowcount
    db.commit()
    return {"imported": imported}


@router.get("/ai")
def ai_costs(year: int, db: DbSession, _: Superadmin, month: int = 0):
    """Trésorerie HT affectée et consommation fournisseur par client, en UTC."""
    if not 2000 <= year <= 2100 or not 0 <= month <= 12:
        raise HTTPException(422, "Période invalide")
    start = Day(year, month or 1, 1)
    end = shift(start, 1 if month else 12)
    companies = {
        key: {
            "id": key,
            "name": name,
            "incomeCents": 0,
            "expenseCents": 0,
            "bookedAiCents": 0,
        }
        for key, name in db.execute(select(Company.id, Company.name))
    }
    for cid, amounts in ai_limits.journal_totals(db, start, end).items():
        if cid in companies:
            companies[cid].update(amounts)

    usage = AIUsage
    dimensions = (usage.company_id, usage.provider, usage.model, usage.feature)
    stmt = (
        select(
            usage.company_id.label("companyId"),
            usage.provider,
            usage.model,
            usage.feature,
            func.count().label("calls"),
            func.sum(usage.input_tokens).label("inputTokens"),
            func.sum(usage.output_tokens).label("outputTokens"),
            func.sum(usage.cache_read).label("cacheRead"),
            func.sum(usage.cache_write).label("cacheWrite"),
            func.sum(case((usage.measured.is_(False), 1), else_=0)).label(
                "missingUsage"
            ),
            func.sum(
                case((usage.measured.is_(True) & usage.cost_eur.is_(None), 1), else_=0)
            ).label("unpriced"),
            func.coalesce(func.sum(usage.cost_usd), 0).label("costUsd"),
            func.coalesce(func.sum(usage.cost_eur), 0).label("costEur"),
        )
        .where(usage.recorded_at >= start, usage.recorded_at < end)
        .group_by(*dimensions)
        .order_by(*dimensions)
    )
    rows = []
    for row in db.execute(stmt).mappings():
        cid = row["companyId"]
        if cid not in companies:
            companies[cid] = {
                "id": cid,
                "name": f"Entreprise supprimée #{cid}",
                "incomeCents": 0,
                "expenseCents": 0,
                "bookedAiCents": 0,
            }
        rows.append(dict(row))
    fx = db.scalar(select(ExchangeRate).order_by(ExchangeRate.day.desc()).limit(1))
    first = db.scalar(select(func.min(usage.recorded_at)))
    return {
        "fxDate": fx.day if fx else None,
        "usdPerEuro": float(fx.usd_per_euro) if fx else None,
        "trackingSince": first.date() if first else None,
        "companies": list(companies.values()),
        "usage": rows,
    }


@router.get("/ai/limits")
def limits(db: DbSession, admin: Superadmin):
    recipient = db.get(AIRecipient, admin.id)
    return ai_limits.report(db) | {
        "emailAvailable": available(admin),
        "emailEnabled": bool(
            recipient and recipient.email == admin.email and available(admin)
        ),
    }


@router.put("/ai/limits/{plan}", status_code=204)
def update_limits(plan: str, payload: ai_limits.Policy, db: DbSession, _: Superadmin):
    if plan != payload.plan:
        raise HTTPException(422, "Offre invalide")
    values = {
        "budget_cents": payload.budgetCents,
        "token_limit": payload.tokenLimit,
        "warn_percent": payload.warnPercent,
        "block": payload.block,
        "margin_alerts": payload.marginAlerts,
    }
    stmt = insert(AIPlanPolicy).values(plan=plan, **values)
    db.execute(stmt.on_duplicate_key_update(**values))
    db.commit()


class AlertSubscription(BaseModel):
    enabled: bool = Field(strict=True)


@router.put("/ai/notifications", status_code=204)
def set_notifications(payload: AlertSubscription, db: DbSession, admin: Superadmin):
    if payload.enabled:
        if not available(admin):
            raise HTTPException(403, "Notifications indisponibles")
        db.merge(AIRecipient(user_id=admin.id, email=admin.email))
    else:
        db.execute(delete(AIRecipient).where(AIRecipient.user_id == admin.id))
    db.commit()
