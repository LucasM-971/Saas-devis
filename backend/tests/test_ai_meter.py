from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.core.rate_limit import llm_capacity
from app.llm import client as llm
from app.models import AIUsage, ExchangeRate
from app.services import ai_meter
from tests.conftest import register
from tests.test_admin import _admin_login


def test_counters_and_rates():
    assert ai_meter.counters(
        "gemini",
        {
            "promptTokenCount": 100,
            "cachedContentTokenCount": 80,
            "candidatesTokenCount": 4,
            "thoughtsTokenCount": 6,
        },
    ) == (20, 10, 80, 0)
    assert ai_meter.counters(
        "mistral", {"prompt_tokens": 10, "completion_tokens": 9}
    ) == (10, 9, 0, 0)
    assert ai_meter.counters("ollama", {"prompt_eval_count": 10, "eval_count": 5}) == (
        10,
        5,
        0,
        0,
    )
    assert ai_meter.counters("anthropic", None) is None
    assert ai_meter.price_usd("anthropic", "unknown", (1, 2, 3, 4)) is None
    assert ai_meter.price_usd("anthropic", llm.MODEL, (100000, 0, 0, 0)) == Decimal(
        "0.01"
    )
    assert ai_meter.price_usd("anthropic", llm.MODEL, (100000, 0, 1, 0)) == Decimal(
        "0.05000005"
    )


def test_report_and_cache(client, db_sessionmaker, monkeypatch):
    today = datetime.now(UTC).date()
    url = f"/api/v1/admin/ai?year={today.year}&month={today.month}"
    user = register(client, email="a@example.com")
    cid = int(client.get("/api/v1/companies/current", headers=user).json()["id"])
    assert client.get(url, headers=user).status_code == 404
    admin = _admin_login(client, monkeypatch, register(client, email="b@example.com"))
    other = int(client.get("/api/v1/companies/current", headers=admin).json()["id"])
    reply = SimpleNamespace(
        model=llm.MODEL,
        usage=SimpleNamespace(
            input_tokens=100,
            output_tokens=20,
            cache_read_input_tokens=200,
            cache_creation_input_tokens=80,
        ),
        content=[SimpleNamespace(type="text", text='{"answer":"ok","buttons":[]}')],
    )
    monkeypatch.setattr(
        llm,
        "_client",
        lambda: SimpleNamespace(
            messages=SimpleNamespace(create=lambda **kwargs: reply)
        ),
    )
    llm.clear_reply_cache()
    with db_sessionmaker() as db:
        db.add(ExchangeRate(day=today, usd_per_euro=Decimal("1.25")))
        db.commit()
        with llm_capacity(db, cid, "Chat"):
            for _ in range(2):
                llm.generate_reply(
                    message="test mesure",
                    company_name="A",
                    qas=[],
                    blocs=[],
                    history=[],
                    prix_m2=None,
                )
        with llm_capacity(db, other, "Assistant"):
            reply.content[0].text = "bad"
            reply.usage = None
            with pytest.raises(llm.LLMUnavailable):
                llm.haiku_structured(system="", messages=[], schema={})
            ai_meter.record(
                "mistral", "unknown", {"prompt_tokens": 4, "completion_tokens": 8}
            )
        db.rollback()
        assert db.query(AIUsage).count() == 3
    llm.clear_reply_cache()
    for kind, category in [
        ("income", "Vente"),
        ("expense", "IA"),
        ("expense", "Domaine"),
    ]:
        result = client.post(
            "/api/v1/admin/entries",
            headers=admin,
            json={
                "date": today.isoformat(),
                "kind": kind,
                "label": "Test",
                "category": category,
                "amountCents": 1200,
                "vatCents": 200,
                "companyId": cid,
            },
        )
        assert result.status_code == 201
    report = client.get(url, headers=admin).json()
    assert report["usdPerEuro"] == 1.25
    company = next(c for c in report["companies"] if c["id"] == cid)
    assert (
        company["incomeCents"]
        == company["expenseCents"]
        == company["bookedAiCents"]
        == 1000
    )
    row = next(r for r in report["usage"] if r["companyId"] == cid)
    assert row["calls"] == 1 and row["cacheWrite"] == 80 and row["cacheRead"] == 200
    assert row["costUsd"] == pytest.approx(0.000032)
    assert row["costEur"] == pytest.approx(0.0000256)
    assert sum(r["missingUsage"] for r in report["usage"]) == 1
    assert sum(r["unpriced"] for r in report["usage"]) == 1
    assert not client.get(
        f"/api/v1/admin/ai?year={today.year - 1}", headers=admin
    ).json()["usage"]
