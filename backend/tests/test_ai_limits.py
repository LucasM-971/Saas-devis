from datetime import UTC, datetime
from decimal import Decimal

import pytest
from fastapi import HTTPException

from app.config import settings
from app.core.rate_limit import llm_capacity
from app.email import notifications
from app.models import AIUsage, Company, PlatformEntry
from app.services import ai_limits, ai_notifications
from app.services.platform_finance import shift
from tests.conftest import register
from tests.test_admin import _admin_login

BASE = "/api/v1/admin/ai/"
LIMITS = BASE + "limits"


def setup_accounts(client, monkeypatch):
    customer = register(client, email="a@example.com")
    cid = int(client.get("/api/v1/companies/current", headers=customer).json()["id"])
    admin = _admin_login(client, monkeypatch, register(client, email="b@example.com"))
    return customer, cid, admin


def add_usage(db, cid, cost, month=None):
    db.add(
        AIUsage(
            company_id=cid,
            recorded_at=month or datetime.now(UTC).replace(tzinfo=None),
            provider="test",
            model="test",
            feature="Chat",
            measured=True,
            input_tokens=50,
            output_tokens=20,
            cache_write=20,
            cache_read=10,
            cost_eur=cost,
        )
    )


def test_plan_limits(client, db_sessionmaker, monkeypatch):
    customer, cid, admin = setup_accounts(client, monkeypatch)
    with db_sessionmaker.begin() as db:
        db.get(Company, cid).plan = "essentiel"
        add_usage(db, cid, 4)
        add_usage(db, cid, 500, shift(ai_limits.month_start(), -1))
    result = client.get(LIMITS, headers=admin).json()
    policy = next(p for p in result["plans"] if p["plan"] == "essentiel")
    url = LIMITS + "/essentiel"
    assert client.get(LIMITS, headers=customer).status_code == 404
    assert client.put(url, headers=customer, json=policy).status_code == 404
    for changes in (
        {"plan": "pro"},
        {"warnPercent": 100},
        {"tokenLimit": 0},
        {"budgetCents": None, "block": True},
    ):
        assert client.put(url, headers=admin, json=policy | changes).status_code == 422
    row = next(c for c in result["companies"] if c["id"] == cid)
    assert row["tokens"] == 100 and not row["blocked"]
    assert {a["kind"] for a in row["alerts"]} == {"ai_budget_warning", "ai_no_income"}
    policy.update(tokenLimit=100, block=True)
    assert client.put(url, headers=admin, json=policy).status_code == 204
    response = client.post(
        "/api/v1/widget/preview/message", headers=customer, json={"message": "Bonjour"}
    )
    assert response.status_code == 429 and response.json() == {"code": 12429}
    with db_sessionmaker.begin() as db:
        db.get(Company, cid).plan = "pro"
    with db_sessionmaker() as db, llm_capacity(db, cid):
        pass
    with db_sessionmaker.begin() as db:
        db.get(Company, cid).plan = "essentiel"
        add_usage(db, cid, 1)
    policy.update(tokenLimit=None)
    assert client.put(url, headers=admin, json=policy).status_code == 204
    with (
        db_sessionmaker() as db,
        pytest.raises(HTTPException) as raised,
        llm_capacity(db, cid),
    ):
        pytest.fail("budget atteint")
    assert raised.value.status_code == 429
    assert (
        client.put(url, headers=admin, json=policy | {"budgetCents": 600}).status_code
        == 204
    )
    with (
        db_sessionmaker() as db,
        llm_capacity(db, cid),
        db_sessionmaker() as second,
        pytest.raises(HTTPException),
        llm_capacity(second, cid),
    ):
        pytest.fail("appels simultanés")
    next_month = shift(ai_limits.month_start(), 1)
    monkeypatch.setattr(ai_limits, "month_start", lambda: next_month)
    with db_sessionmaker() as db, llm_capacity(db, cid):
        pass


def test_margin_and_mail(client, db_sessionmaker, monkeypatch):
    _, cid, admin = setup_accounts(client, monkeypatch)
    with db_sessionmaker.begin() as db:
        db.get(Company, cid).plan = "pro"
        add_usage(db, cid, Decimal("4.25"))
        for kind, category, amount in [
            ("income", "Vente", 600),
            ("expense", "Serveur", 240),
            ("expense", "IA", 1200),
        ]:
            db.add(
                PlatformEntry(
                    company_id=cid,
                    booked_on=ai_limits.month_start(),
                    label="Test",
                    kind=kind,
                    category=category,
                    amount_cents=amount,
                    vat_cents=amount // 6,
                    reference="",
                )
            )
    data = client.get(LIMITS, headers=admin).json()
    row = next(c for c in data["companies"] if c["id"] == cid)
    assert row["marginEur"] == -1.25 and not row["blocked"]
    assert row["alerts"][0]["kind"] == "ai_loss"
    assert any(
        a["kind"] == "ai_loss"
        for a in client.get("/api/v1/admin/overview", headers=admin).json()["alerts"]
    )
    url = BASE + "notifications"
    assert client.put(url, headers=admin, json={"enabled": True}).status_code == 403
    monkeypatch.setattr(settings, "email_mode", "smtp")
    monkeypatch.setattr(settings, "smtp_host", "test")
    sent = []
    monkeypatch.setattr(
        notifications, "safe_send", lambda **kwargs: sent.append(kwargs) or True
    )
    assert client.put(url, headers=admin, json={"enabled": True}).status_code == 204
    for _ in range(2):
        with db_sessionmaker.begin() as db:
            ai_notifications.digest(db)
    assert len(sent) == 1 and sent[0]["to"] == "b@example.com"
    assert client.put(url, headers=admin, json={"enabled": False}).status_code == 204
    with db_sessionmaker.begin() as db:
        add_usage(db, cid, None)
    with db_sessionmaker.begin() as db:
        ai_notifications.digest(db)
    assert len(sent) == 1
    assert next(
        c
        for c in client.get(LIMITS, headers=admin).json()["companies"]
        if c["id"] == cid
    )["incomplete"]
