from datetime import UTC, date, datetime

from app.models import Company, PlatformEntry
from app.services import platform_finance as finance
from app.services import stripe_billing
from tests.conftest import register
from tests.test_admin import _admin_login

BASE = "/api/v1/admin"


def test_finance(client, monkeypatch, db_sessionmaker):
    user = register(client, email="client@example.com")
    company = int(client.get("/api/v1/companies/current", headers=user).json()["id"])
    headers = _admin_login(
        client, monkeypatch, register(client, email="admin@example.com")
    )
    monkeypatch.setattr("app.api.v1.admin_finance.today", lambda: date(2026, 3, 31))
    url = BASE + "/finance?year=2026"
    assert client.get(url, headers=user).status_code == 404
    assert (
        client.post(
            BASE + "/settings",
            headers=headers,
            json={"goalCents": 30000, "openingCents": 2000},
        ).status_code
        == 204
    )
    rule = {
        "start": "2026-01-31",
        "label": "Modèle",
        "amountCents": 120,
        "vatCents": 20,
        "category": "IA",
        "companyId": company,
    }
    result = client.post(BASE + "/rules", headers=headers, json=rule)
    assert result.status_code == 201, result.text
    with db_sessionmaker() as db:
        finance.generate(db, date(2026, 3, 31))
        db.commit()
        assert db.query(PlatformEntry).count() == 3
        assert (
            db.query(PlatformEntry)
            .filter_by(booked_on=date(2026, 2, 28))
            .one()
            .company_id
            == company
        )
    data = client.get(url, headers=headers).json()
    assert data["balanceCents"] == 1640 and data["forecast"][0]["balanceCents"] == 1520
    assert data["goalCents"] == 30000
    assert next(c for c in data["clients"] if c["id"] == company)["expenseCents"] == 300
    assert (
        client.post(
            BASE + f"/rules/{result.json()['id']}/stop", headers=headers
        ).status_code
        == 204
    )
    csv = "Date;Libellé;Montant;Référence\n01/03/2026;OpenAI;-10,45;A\n01/03/2026;OpenAI;-10,45;A\n"
    preview = client.post(
        BASE + "/bank/preview", headers=headers, files={"file": ("a.csv", csv.encode())}
    )
    rows = preview.json()["rows"]
    assert rows[0]["amountCents"] == -1045 and rows[1]["duplicate"]
    assert rows[0]["category"] == "IA"
    rows[0]["vatCents"] = 145
    for expected in [1, 0]:
        assert client.post(
            BASE + "/bank/import", headers=headers, json={"rows": rows}
        ).json() == {"imported": expected}
    entries = client.get(BASE + "/report?year=2026", headers=headers).json()["entries"]
    key = next(row["id"] for row in entries if row["source"] == "bank")
    assert next(row for row in entries if row["source"] == "bank")["vatCents"] == 145
    path = BASE + f"/entries/{key}"
    assert (
        client.post(
            path + "/company", headers=headers, json={"companyId": company}
        ).status_code
        == 204
    )
    receipt = path + "/receipt"
    assert (
        client.post(
            receipt, headers=headers, files={"file": ("a.pdf", b"bad")}
        ).status_code
        == 422
    )
    assert (
        client.post(
            receipt, headers=headers, files={"file": ("a.pdf", b"%PDF-1.5")}
        ).status_code
        == 204
    )
    assert client.get(receipt, headers=user).status_code == 404
    assert client.get(receipt, headers=headers).content == b"%PDF-1.5"


def test_cash_events(client, db_sessionmaker, monkeypatch):
    headers = register(client, email="a@example.com")
    cid = int(client.get("/api/v1/companies/current", headers=headers).json()["id"])
    timestamp = int(datetime(2026, 1, 1, tzinfo=UTC).timestamp())
    invoice = {
        "id": "in_x",
        "currency": "eur",
        "customer": "cus_1",
        "parent": {"subscription_details": {"subscription": "sub_x"}},
        "amount_paid": 1200,
        "total_taxes": [{"amount": 200}],
    }
    with db_sessionmaker() as db:
        company = db.get(Company, cid)
        company.stripe_customer_id = "cus_1"
        db.commit()
        for event_id in ["evt_a", "evt_a", "evt_b"]:
            stripe_billing.handle_event(
                db,
                {
                    "id": event_id,
                    "type": "invoice.payment_succeeded",
                    "created": timestamp,
                    "data": {"object": invoice},
                },
            )
        monkeypatch.setattr(stripe_billing, "_refund_invoice", lambda obj: invoice)
        charge = {
            "id": "ch_1",
            "currency": "eur",
            "customer": "cus_1",
            "refunds": {
                "data": [
                    {
                        "id": "re_a",
                        "amount": 300,
                        "created": timestamp,
                        "status": "succeeded",
                    }
                ]
            },
        }
        stripe_billing.handle_event(
            db, {"id": "evt_c", "type": "charge.refunded", "data": {"object": charge}}
        )
        assert db.query(PlatformEntry).count() == 2
        report = finance.dashboard(db, 2026, date(2026, 3, 2))
        assert report["balanceCents"] == 900
        assert report["clients"][0]["incomeCents"] == 1000
        assert report["clients"][0]["expenseCents"] == 250


def test_dev_access_limited_to_local_session(monkeypatch):
    from types import SimpleNamespace

    from app.api.v1.admin import is_superadmin
    from app.config import settings

    user = SimpleNamespace(
        id=8,
        email="lucas@atelier-dupont.fr",
        email_verified_at=datetime.now(UTC),
        two_factor_enabled=False,
    )
    request = SimpleNamespace(
        url=SimpleNamespace(hostname="localhost"),
        state=SimpleNamespace(session_id="test"),
    )
    monkeypatch.setattr(settings, "environment", "dev")
    monkeypatch.setattr(settings, "local_dev_admin_id", 8)
    assert is_superadmin(user, request)
    request.url.hostname = "dashboard.example.com"
    assert not is_superadmin(user, request)
    request.url.hostname = "localhost"
    monkeypatch.setattr(settings, "environment", "prod")
    assert not is_superadmin(user, request)


def test_cohorts(client, db_sessionmaker):
    from app.models.platform_entry import SubscriptionChange

    user = register(client, email="cohort@example.com")
    cid = int(client.get("/api/v1/companies/current", headers=user).json()["id"])
    with db_sessionmaker() as db:
        db.get(Company, cid).created_at = datetime(2026, 1, 1)
        for day, paying in [
            (datetime(2026, 1, 3), True),
            (datetime(2026, 2, 2), False),
            (datetime(2026, 2, 3), True),
            (datetime(2026, 2, 4), False),
        ]:
            db.add(SubscriptionChange(company_id=cid, observed_at=day, paying=paying))
        db.commit()
        months = finance.dashboard(db, 2026, date(2026, 3, 1))["months"]
        assert months[0]["converted"] == months[0]["trials"] == 1
        assert months[1]["starting"] == months[1]["lost"] == 1
        assert months[2]["starting"] == 0


def test_relay_dev_only(monkeypatch):
    import hashlib
    import hmac
    import time

    import pytest
    import stripe

    from app.config import settings

    monkeypatch.setattr(settings, "environment", "dev")
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_x")
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_production")
    monkeypatch.setattr(settings, "local_stripe_cli_secret", "whsec_development")
    payload = b'{"object":"event","type":"test","livemode":false,"data":{"object":{}}}'
    timestamp = str(int(time.time()))
    digest = hmac.new(
        b"whsec_development", timestamp.encode() + b"." + payload, hashlib.sha256
    ).hexdigest()
    signature = f"t={timestamp},v1={digest}"
    assert stripe_billing.parse_event(payload, signature)["type"] == "test"
    monkeypatch.setattr(settings, "environment", "prod")
    with pytest.raises(stripe.SignatureVerificationError):
        stripe_billing.parse_event(payload, signature)
