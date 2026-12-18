"""Seuils mensuels par entreprise. Les montants ne sont arrondis que pour affichage."""

from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import case, func, select

from app import database
from app.models import AIPlanPolicy, AIUsage, Company, PlatformEntry
from app.services.platform_finance import shift


class Policy(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    plan: Literal["gratuit", "essentiel", "pro"]
    budgetCents: int | None = Field(ge=1, le=100_000_000)
    tokenLimit: int | None = Field(ge=1, le=10_000_000_000)
    warnPercent: int = Field(ge=1, le=99)
    block: bool
    marginAlerts: bool

    @model_validator(mode="after")
    def require_limit(self):
        if self.block and not (self.budgetCents or self.tokenLimit):
            raise ValueError("Blocage sans limite")
        return self


DEFAULTS = {"gratuit": 100, "essentiel": 500, "pro": 1000}


def policies(db):
    result = {
        name: Policy(
            plan=name,
            budgetCents=cents,
            tokenLimit=None,
            warnPercent=80,
            block=False,
            marginAlerts=True,
        )
        for name, cents in DEFAULTS.items()
    }
    for row in db.scalars(select(AIPlanPolicy)):
        result[row.plan] = Policy(
            plan=row.plan,
            budgetCents=row.budget_cents,
            tokenLimit=row.token_limit,
            warnPercent=row.warn_percent,
            block=row.block,
            marginAlerts=row.margin_alerts,
        )
    return result


def month_start():
    return datetime.now(UTC).date().replace(day=1)


def usage_totals(db, start, cid=None):
    a = AIUsage
    stmt = (
        select(
            a.company_id,
            func.sum(a.input_tokens + a.output_tokens + a.cache_read + a.cache_write),
            func.coalesce(func.sum(a.cost_eur), 0),
            func.sum(case((a.cost_eur.is_(None), 1), else_=0)),
        )
        .where(a.recorded_at >= start, a.recorded_at < shift(start, 1))
        .group_by(a.company_id)
    )
    if cid is not None:
        stmt = stmt.where(a.company_id == cid)
    return {
        key: (int(tokens), Decimal(cost), bool(missing))
        for key, tokens, cost, missing in db.execute(stmt)
    }


def journal_totals(db, start, end):
    e = PlatformEntry
    result = {}
    for cid, kind, category, amount in db.execute(
        select(e.company_id, e.kind, e.category, func.sum(e.amount_cents - e.vat_cents))
        .where(
            e.cancelled_at.is_(None),
            e.company_id.is_not(None),
            e.booked_on >= start,
            e.booked_on < end,
        )
        .group_by(e.company_id, e.kind, e.category)
    ):
        amounts = result.setdefault(
            cid, {"incomeCents": 0, "expenseCents": 0, "bookedAiCents": 0}
        )
        field = (
            "incomeCents"
            if kind == "income"
            else (
                "bookedAiCents"
                if category.strip().casefold() == "ia"
                else "expenseCents"
            )
        )
        amounts[field] += int(amount)
    return result


def reached(rule, tokens, cost):
    return bool(
        (rule.tokenLimit and tokens >= rule.tokenLimit)
        or (rule.budgetCents and cost * 100 >= rule.budgetCents)
    )


def enforced_policy(cid):
    # Lecture hors transaction métier, pour voir les changements administrateur immédiatement.
    with database.LimitSession() as db:
        row = db.scalar(
            select(AIPlanPolicy)
            .join(Company, Company.plan == AIPlanPolicy.plan)
            .where(Company.id == cid, AIPlanPolicy.block.is_(True))
        )
        if row:
            return Policy(
                plan=row.plan,
                budgetCents=row.budget_cents,
                tokenLimit=row.token_limit,
                warnPercent=row.warn_percent,
                block=row.block,
                marginAlerts=row.margin_alerts,
            )
    return None


def enforce(cid, rule):
    with database.LimitSession() as db:
        tokens, cost, _ = usage_totals(db, month_start(), cid).get(
            cid, (0, Decimal(0), False)
        )
    if reached(rule, tokens, cost):
        raise HTTPException(429, "Limite IA mensuelle atteinte")


def euros(amount):
    if 0 < abs(amount) < Decimal("0.01"):
        return "entre −0,01 € et 0 €" if amount < 0 else "moins de 0,01 €"
    return f"{amount:.2f} €".replace(".", ",")


def report(db):
    start = month_start()
    rules = policies(db)
    usage = usage_totals(db, start)
    journal = journal_totals(db, start, shift(start, 1))
    rows = []
    for cid, name, plan in db.execute(
        select(Company.id, Company.name, Company.plan).where(
            Company.is_active.is_(True)
        )
    ):
        rule = rules[plan]
        tokens, cost, incomplete = usage.get(cid, (0, Decimal(0), False))
        ledger = journal.get(cid, {})
        income = ledger.get("incomeCents", 0)
        margin = Decimal(income - ledger.get("expenseCents", 0)) / 100 - cost
        alerts = []
        blocked = rule.block and reached(rule, tokens, cost)
        for key, label, value, limit in [
            ("budget", "Budget IA", cost * 100, rule.budgetCents),
            ("tokens", "Tokens", tokens, rule.tokenLimit),
        ]:
            if limit and value * 100 >= rule.warnPercent * limit:
                full = value >= limit
                detail = (
                    euros(cost) + " / " + euros(Decimal(limit) / 100)
                    if key == "budget"
                    else f"{tokens:,} / {limit:,}".replace(",", " ")
                )
                alerts.append(
                    {
                        "kind": "ai_" + key + ("_limit" if full else "_warning"),
                        "severity": "critical" if full else "warning",
                        "message": f"{label} · {detail}"
                        + (" · IA bloquée" if full and blocked else ""),
                    }
                )
        if incomplete:
            alerts.append(
                {
                    "kind": "ai_incomplete",
                    "severity": "warning",
                    "message": "Consommation IA incomplète · seuils calculés sur les mesures disponibles",
                }
            )
        if rule.marginAlerts and margin < 0:
            alerts.append(
                {
                    "kind": "ai_loss" if income else "ai_no_income",
                    "severity": "critical" if income else "warning",
                    "message": (
                        "Marge directe estimée " + euros(margin)
                        if income
                        else "Charges sans recette HT affectée ce mois-ci · "
                        + euros(-margin)
                    ),
                }
            )
        rows.append(
            {
                "id": cid,
                "name": name,
                "plan": plan,
                "tokens": tokens,
                "costEur": float(cost),
                "marginEur": float(margin)
                if not incomplete and (cid in usage or cid in journal)
                else None,
                "incomeCents": income,
                "incomplete": incomplete,
                "blocked": blocked,
                "alerts": alerts,
            }
        )
    rows.sort(
        key=lambda r: (not r["blocked"], not r["alerts"], -r["costEur"], r["name"])
    )
    return {
        "month": start.strftime("%Y-%m"),
        "plans": list(rules.values()),
        "companies": rows,
    }
