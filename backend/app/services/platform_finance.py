"""Trésorerie en centimes et historique observé des abonnements."""

import calendar
from collections import Counter
from datetime import UTC, date, datetime

from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert
from sqlalchemy.orm import Session

from app.models import Company, PlatformEntry
from app.models.platform_entry import CostRule, FinanceSettings, SubscriptionChange
from app.services.features import PLAN_PRICES


def today():
    return datetime.now(UTC).date()


def shift(day: date, count: int) -> date:
    year, m = divmod(day.year * 12 + day.month - 1 + count, 12)
    return date(year, m + 1, min(day.day, calendar.monthrange(year, m + 1)[1]))


def post_once(db, key, **values):
    stmt = insert(PlatformEntry).values(external_key=key, **values)
    db.execute(stmt.on_duplicate_key_update(id=PlatformEntry.id))


def due(rule, month):
    day = shift(
        rule.start, 12 * (month.year - rule.start.year) + month.month - rule.start.month
    )
    return day if day >= rule.start and (not rule.end or day <= rule.end) else None


def generate(db: Session, as_of: date):
    rules = db.scalars(
        select(CostRule).where(CostRule.stopped.is_(False)).with_for_update()
    )
    for rule in rules:
        month = rule.start.replace(day=1)
        while month <= as_of:
            day = due(rule, month)
            if not day or day > as_of:
                break
            post_once(
                db,
                f"rule:{rule.id}:{day}",
                booked_on=day,
                kind="expense",
                source="recurring",
                category=rule.category,
                company_id=rule.company_id,
                label=rule.label,
                reference=f"Règle {rule.id}",
                created_by=rule.created_by,
                amount_cents=rule.amount_cents,
                vat_cents=rule.vat_cents,
            )
            month = shift(month, 1)


def observe(db, company, status):
    # Un impayé temporaire ne vaut pas résiliation.
    if status not in (None, "active", "canceled", "unpaid", "incomplete_expired"):
        return
    previous = db.scalar(
        select(SubscriptionChange.paying)
        .where(SubscriptionChange.company_id == company.id)
        .order_by(SubscriptionChange.id.desc())
        .limit(1)
    )
    if bool(previous) != (status == "active"):
        db.add(
            SubscriptionChange(
                company_id=company.id,
                paying=status == "active",
                observed_at=datetime.now(UTC).replace(tzinfo=None),
            )
        )


def dashboard(db: Session, year: int, as_of: date):
    prefs = db.get(FinanceSettings, 1)
    opening = balance = prefs.opening if prefs else 0
    months = [
        {
            "month": i,
            "incomeCents": 0,
            "expenseCents": 0,
            "starting": 0,
            "lost": 0,
            "trials": 0,
            "converted": 0,
        }
        for i in range(1, 13)
    ]
    clients = {}
    mrr = 0
    changes = list(
        db.scalars(
            select(SubscriptionChange).order_by(
                SubscriptionChange.observed_at, SubscriptionChange.id
            )
        )
    )
    converted = {c.company_id for c in changes if c.paying}
    paying = set()
    index = 0
    for m in months:
        start = datetime(year, m["month"], 1)
        while index < len(changes) and changes[index].observed_at < start:
            change = changes[index]
            (paying.add if change.paying else paying.discard)(change.company_id)
            index += 1
        if start.date() <= as_of:
            m["starting"] = len(paying)
    for company in db.scalars(select(Company)):
        clients[company.id] = {
            "id": company.id,
            "name": company.name,
            "incomeCents": 0,
            "expenseCents": 0,
        }
        if company.is_active and company.subscription_status == "active":
            mrr += PLAN_PRICES.get(company.plan, {}).get("monthly", 0) * 100
        if company.created_at.year == year:
            m = months[company.created_at.month - 1]
            m["trials"] += 1
            m["converted"] += int(
                company.id in converted or company.subscription_status == "active"
            )
    # Une perte par client présent à l'ouverture, même s'il revient ensuite.
    active_since = {}
    for c in changes:
        if c.paying:
            active_since.setdefault(c.company_id, c.observed_at)
        else:
            previous = active_since.pop(c.company_id, None)
            if (
                previous
                and c.observed_at.year == year
                and previous
                < c.observed_at.replace(
                    day=1, hour=0, minute=0, second=0, microsecond=0
                )
            ):
                months[c.observed_at.month - 1]["lost"] += 1

    costs = Counter()
    shared = variable = 0
    current = as_of.replace(day=1)
    for row in db.scalars(
        select(PlatformEntry).where(PlatformEntry.cancelled_at.is_(None))
    ):
        income = row.kind == "income"
        if row.booked_on <= as_of:
            balance += row.amount_cents if income else -row.amount_cents
        if (
            not income
            and row.source != "recurring"
            and shift(current, -3) <= row.booked_on < current
        ):
            variable += row.amount_cents
        if row.booked_on.year != year:
            continue
        field = "incomeCents" if income else "expenseCents"
        months[row.booked_on.month - 1][field] += row.amount_cents
        net = row.amount_cents - row.vat_cents
        if row.company_id in clients:
            clients[row.company_id][field] += net
        elif not income:
            shared += net
        if not income:
            costs[row.category] += net
    rules = list(
        db.scalars(
            select(CostRule).where(CostRule.stopped.is_(False)).order_by(CostRule.id)
        )
    )
    forecast = []
    projected = balance - sum(
        r.amount_cents for r in rules if (due(r, current) or as_of) > as_of
    )
    for n in range(1, 7):
        month = shift(current, n)
        expense = (variable + 1) // 3 + sum(
            r.amount_cents for r in rules if due(r, month)
        )
        projected += mrr - expense
        forecast.append(
            {
                "month": month.strftime("%Y-%m"),
                "incomeCents": mrr,
                "expenseCents": expense,
                "balanceCents": projected,
            }
        )
    return {
        "goalCents": prefs.goal if prefs else 0,
        "openingCents": opening,
        "balanceCents": balance,
        "clients": list(clients.values()),
        "sharedCents": shared,
        "months": months,
        "forecast": forecast,
        "costs": [{"category": k, "amountCents": v} for k, v in costs.most_common()],
        "rules": [
            {
                "id": r.id,
                "label": r.label,
                "category": r.category,
                "amountCents": r.amount_cents,
                "vatCents": r.vat_cents,
                "companyId": r.company_id,
                "start": r.start,
                "end": r.end,
            }
            for r in rules
        ],
    }
