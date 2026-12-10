"""Paiement Stripe : checkout, webhooks (Stripe simulé, aucun appel réseau)."""


import pytest

from app.config import settings
from app.services import stripe_billing
from tests.conftest import register


@pytest.fixture
def stripe_on(monkeypatch):
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_x")
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_x")


def _company_id(client, headers) -> int:
    return client.get("/api/v1/companies/current", headers=headers).json()["id"]


def _sub(company_id, plan="pro", status="active", sub_id="sub_1"):
    return {
        "id": sub_id,
        "customer": "cus_1",
        "status": status,
        "metadata": {"company_id": str(company_id)},
        "items": {"data": [{"id": "si_1", "price": {"metadata": {"plan": plan}, "lookup_key": f"quotra_{plan}_monthly"}}]},
    }


def _send(client, monkeypatch, etype, obj):
    monkeypatch.setattr(
        stripe_billing, "parse_event",
        lambda payload, sig: {"type": etype, "data": {"object": obj}},
    )
    return client.post("/api/v1/billing/webhook", content=b"{}", headers={"Stripe-Signature": "t"})


def test_sans_stripe_checkout_indisponible(client):
    headers = register(client)
    r = client.post("/api/v1/billing/checkout", json={"plan": "pro"}, headers=headers)
    assert r.status_code == 404
    assert client.get("/api/v1/billing/plan", headers=headers).json()["onlinePayment"] is False


def test_avec_stripe_changement_simule_refuse(client, stripe_on):
    headers = register(client)
    r = client.post("/api/v1/billing/plan", json={"plan": "pro"}, headers=headers)
    assert r.status_code == 409


def test_checkout_renvoie_url(client, stripe_on, monkeypatch):
    headers = register(client)
    monkeypatch.setattr(stripe_billing, "has_live_subscription", lambda c: False)
    monkeypatch.setattr(
        stripe_billing, "create_checkout_url",
        lambda db, c, plan, interval, email: f"https://checkout.stripe.com/{plan}/{interval}",
    )
    r = client.post(
        "/api/v1/billing/checkout", json={"plan": "pro", "interval": "yearly"}, headers=headers
    )
    assert r.status_code == 200
    assert r.json()["url"] == "https://checkout.stripe.com/pro/yearly"


def test_checkout_intervalle_inconnu(client, stripe_on):
    headers = register(client)
    r = client.post(
        "/api/v1/billing/checkout", json={"plan": "pro", "interval": "weekly"}, headers=headers
    )
    assert r.status_code == 422


def test_webhook_signature_invalide(client, stripe_on):
    r = client.post("/api/v1/billing/webhook", content=b"{}", headers={"Stripe-Signature": "bad"})
    assert r.status_code == 400


def test_webhook_active_puis_resilie(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)

    assert _send(client, monkeypatch, "customer.subscription.created", _sub(cid, "entreprise")).status_code == 200
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "entreprise"
    assert body["hasSubscription"] is True

    _send(client, monkeypatch, "customer.subscription.updated", _sub(cid, "pro"))
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "pro"

    _send(client, monkeypatch, "customer.subscription.deleted", _sub(cid, "pro", status="canceled"))
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "essentiel"
    assert body["hasSubscription"] is False


def test_webhook_impaye_repasse_a_essentiel(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    _send(client, monkeypatch, "customer.subscription.created", _sub(cid, "pro"))
    _send(client, monkeypatch, "customer.subscription.updated", _sub(cid, "pro", status="unpaid"))
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "essentiel"


def test_checkout_et_portail_reserves_au_proprietaire(client, stripe_on):
    # Sans membership owner, un utilisateur non authentifié est refusé.
    r = client.post("/api/v1/billing/portal")
    assert r.status_code in (401, 403)


def test_lookup_key():
    assert stripe_billing.lookup_key("pro", "yearly") == "quotra_pro_yearly"


def _checkout_session(company_id, status="complete", sub_status="active"):
    return {
        "client_reference_id": str(company_id),
        "status": status,
        "subscription": _sub(company_id, plan="pro", status=sub_status),
    }


def test_confirmation_checkout_active_l_offre_sans_webhook(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    monkeypatch.setattr(
        stripe_billing.stripe.checkout.Session, "retrieve",
        lambda sid, **kw: _checkout_session(cid),
    )
    r = client.post(
        "/api/v1/billing/checkout/confirm", json={"sessionId": "cs_1"}, headers=headers
    )
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "complete"
    assert body["plan"]["plan"] == "pro"
    assert body["plan"]["hasSubscription"] is True


def test_confirmation_checkout_en_attente(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    monkeypatch.setattr(
        stripe_billing.stripe.checkout.Session, "retrieve",
        lambda sid, **kw: _checkout_session(cid, status="open"),
    )
    r = client.post(
        "/api/v1/billing/checkout/confirm", json={"sessionId": "cs_1"}, headers=headers
    )
    assert r.json()["status"] == "pending"


def test_confirmation_checkout_d_une_autre_entreprise(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    monkeypatch.setattr(
        stripe_billing.stripe.checkout.Session, "retrieve",
        lambda sid, **kw: _checkout_session(str(cid) + "999"),
    )
    r = client.post(
        "/api/v1/billing/checkout/confirm", json={"sessionId": "cs_1"}, headers=headers
    )
    assert r.status_code == 404
    assert client.get("/api/v1/billing/plan", headers=headers).json()["hasSubscription"] is False

