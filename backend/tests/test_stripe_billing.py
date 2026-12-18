"""Paiement Stripe : checkout, webhooks (Stripe simulé, aucun appel réseau)."""


from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.config import settings
from app.models import Company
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


def _send(client, monkeypatch, etype, obj, *, event_id=None, live=None):
    from uuid import uuid4

    event_id = event_id or str(uuid4())
    monkeypatch.setattr(stripe_billing.stripe.Subscription, "retrieve", lambda *a, **kw: live or obj)
    monkeypatch.setattr(
        stripe_billing, "parse_event",
        lambda payload, sig: {"id": event_id, "type": etype, "data": {"object": obj}},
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


def test_sans_stripe_prod_ne_simule_pas_par_defaut(client, monkeypatch):
    headers = register(client)
    monkeypatch.setattr(settings, "environment", "prod")
    monkeypatch.setattr(settings, "stripe_simulation_enabled", False)
    assert not client.get("/api/v1/billing/plan", headers=headers).json()["simulationAvailable"]
    response = client.post("/api/v1/billing/plan", json={"plan": "pro"}, headers=headers)
    assert response.status_code == 503 and response.json()["code"] == 12011


def test_suppression_attend_fin_du_checkout_et_de_labonnement(client, db_sessionmaker, stripe_on, monkeypatch):
    headers = register(client)
    _with_subscription(client, headers, db_sessionmaker)
    pending = [SimpleNamespace(mode="subscription")]
    subscriptions = [SimpleNamespace(status="canceled"), SimpleNamespace(status="trialing")]

    def sessions(**params):
        assert params["customer"] == "cus_1" and params["status"] == "open"
        return SimpleNamespace(auto_paging_iter=lambda: iter(pending))

    def plans(**params):
        assert params["customer"] == "cus_1" and params["status"] == "all"
        return SimpleNamespace(auto_paging_iter=lambda: iter(subscriptions))

    monkeypatch.setattr(stripe_billing.stripe.checkout.Session, "list", sessions)
    monkeypatch.setattr(stripe_billing.stripe.Subscription, "list", plans)

    def close():
        return client.request("DELETE", "/api/v1/companies/current", json={"confirm": "Acme"}, headers=headers)

    payment = close()
    assert payment.status_code == 409 and payment.json()["code"] == 12012
    pending.clear()
    active = close()
    assert active.status_code == 409 and active.json()["code"] == 12010
    subscriptions[-1].status = "canceled"
    assert close().status_code == 204


def test_evenement_ancien_abonnement_ne_remplace_pas_le_courant(client, db_sessionmaker, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    _set_company(db_sessionmaker, cid, stripe_subscription_id="sub_current", stripe_customer_id="cus_1",
                 plan="pro", subscription_status="active")
    old = _sub(cid, plan="essentiel", sub_id="sub_old")
    current = _sub(cid, plan="pro", sub_id="sub_current")
    monkeypatch.setattr(stripe_billing.stripe.Subscription, "retrieve",
                        lambda sid, **kwargs: current if sid == "sub_current" else old)
    with db_sessionmaker() as db:
        stripe_billing.handle_event(db, {
            "id": "evt_ancien", "type": "customer.subscription.updated", "data": {"object": old}
        })
        assert db.get(Company, cid).stripe_subscription_id == "sub_current"
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "pro"


def test_checkout_renvoie_url(client, stripe_on, monkeypatch):
    headers = register(client)
    monkeypatch.setattr(stripe_billing, "has_live_subscription", lambda c: False)
    monkeypatch.setattr(
        stripe_billing, "create_checkout_url",
        lambda db, c, plan, interval, email, origin=None: f"https://checkout.stripe.com/{plan}/{interval}",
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
    assert body["plan"] == "pro"  # ancienne offre Entreprise rattachée à Pro
    assert body["hasSubscription"] is True

    _send(client, monkeypatch, "customer.subscription.updated", _sub(cid, "pro"))
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "pro"

    _send(client, monkeypatch, "customer.subscription.deleted", _sub(cid, "pro", status="canceled"))
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "gratuit"
    assert body["hasSubscription"] is False


def test_webhook_impaye_repasse_a_gratuit(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    _send(client, monkeypatch, "customer.subscription.created", _sub(cid, "pro"))
    _send(client, monkeypatch, "customer.subscription.updated", _sub(cid, "pro", status="unpaid"))
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "gratuit"


def test_webhook_en_retard_et_deduplique(client, stripe_on, monkeypatch):
    headers = register(client)
    company = _company_id(client, headers)
    old = _sub(company, plan="pro")
    current = _sub(company, plan="pro", status="canceled")
    assert _send(client, monkeypatch, "customer.subscription.updated", old,
                 event_id="evt_retard", live=current).status_code == 200
    assert _send(client, monkeypatch, "customer.subscription.updated", old,
                 event_id="evt_retard").status_code == 200
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "gratuit"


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



# ─── Essai gratuit de 14 jours dès l'inscription, puis lecture seule ─────────


def _set_company(db_sessionmaker, company_id, **fields):
    session = db_sessionmaker()
    company = session.get(Company, company_id)
    for key, value in fields.items():
        setattr(company, key, value)
    session.commit()
    session.close()


def _expire_trial(db_sessionmaker, company_id):
    _set_company(db_sessionmaker, company_id, trial_ends_at=_utcnow() - timedelta(minutes=1))


def _utcnow():
    return datetime.now(UTC).replace(tzinfo=None)


def _capture_checkout(monkeypatch) -> dict:
    captured: dict = {}

    class _Session:
        url = "https://checkout.stripe.com/x"

    def fake_create(**params):
        captured.update(params)
        return _Session()

    monkeypatch.setattr(stripe_billing, "has_live_subscription", lambda c: False)
    monkeypatch.setattr(stripe_billing, "_price_id", lambda plan, interval: "price_1")
    monkeypatch.setattr(stripe_billing, "_ensure_customer", lambda db, c, email: "cus_1")
    monkeypatch.setattr(stripe_billing.stripe.checkout.Session, "create", fake_create)
    return captured


def _checkout(client, headers):
    r = client.post("/api/v1/billing/checkout", json={"plan": "pro"}, headers=headers)
    assert r.status_code == 200, r.text


def _rename(client, headers):
    return client.patch("/api/v1/companies/current", json={"name": "Nouveau nom"}, headers=headers)


def test_inscription_ouvre_14_jours_d_essai(client, stripe_on):
    headers = register(client)
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["access"] is True
    ends = datetime.fromisoformat(body["trialEndsAt"].replace("Z", "+00:00"))
    assert timedelta(days=13, hours=23) < ends - datetime.now(UTC) <= timedelta(days=14, seconds=1)


def test_checkout_pendant_l_essai_reprend_les_jours_restants_sans_carte(
    client, stripe_on, monkeypatch, db_sessionmaker
):
    headers = register(client)
    cid = _company_id(client, headers)
    _set_company(db_sessionmaker, cid, trial_ends_at=_utcnow() + timedelta(days=5, hours=2))
    params = _capture_checkout(monkeypatch)

    _checkout(client, headers)

    assert params["subscription_data"]["trial_period_days"] == 6
    assert params["subscription_data"]["trial_settings"] == {
        "end_behavior": {"missing_payment_method": "cancel"}
    }
    assert params["payment_method_collection"] == "if_required"


def test_checkout_apres_l_essai_paiement_immediat(client, stripe_on, monkeypatch, db_sessionmaker):
    headers = register(client)
    _expire_trial(db_sessionmaker, _company_id(client, headers))
    params = _capture_checkout(monkeypatch)

    _checkout(client, headers)

    assert "trial_period_days" not in params["subscription_data"]
    assert "payment_method_collection" not in params


def test_essai_termine_lecture_seule(client, stripe_on, db_sessionmaker):
    headers = register(client)
    cid = _company_id(client, headers)
    # Offre payante sans abonnement (l'offre gratuite, elle, garde toujours l'accès).
    _set_company(db_sessionmaker, cid, plan="essentiel")
    _expire_trial(db_sessionmaker, cid)

    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["access"] is False
    assert body["trialEndsAt"] is None
    # Consultation toujours possible, écriture refusée.
    assert client.get("/api/v1/companies/current", headers=headers).status_code == 200
    r = _rename(client, headers)
    assert r.status_code == 403
    assert r.json() == {"code": 12006}


def test_essai_termine_assistant_public_desactive(client, stripe_on, db_sessionmaker):
    headers = register(client)
    company = client.get("/api/v1/companies/current", headers=headers).json()
    public_id = company["publicId"]
    assert client.get(f"/api/v1/chat/config/{public_id}").status_code == 200

    # Offre payante sans abonnement (l'offre gratuite garde toujours l'accès).
    _set_company(db_sessionmaker, company["id"], plan="essentiel")
    _expire_trial(db_sessionmaker, company["id"])
    r = client.get(f"/api/v1/chat/config/{public_id}")
    assert r.status_code == 403
    assert r.json() == {"code": 12007}


def test_essai_termine_souscription_et_suppression_restent_possibles(
    client, stripe_on, monkeypatch, db_sessionmaker
):
    headers = register(client)
    _expire_trial(db_sessionmaker, _company_id(client, headers))
    _capture_checkout(monkeypatch)
    _checkout(client, headers)
    r = client.request(
        "DELETE", "/api/v1/companies/current", json={"confirm": "Acme"}, headers=headers
    )
    assert r.status_code == 204, r.text


def test_abonnement_retablit_l_acces(client, stripe_on, monkeypatch, db_sessionmaker):
    headers = register(client)
    cid = _company_id(client, headers)
    _set_company(db_sessionmaker, cid, plan="essentiel")
    _expire_trial(db_sessionmaker, cid)
    assert _rename(client, headers).status_code == 403

    _send(client, monkeypatch, "customer.subscription.created", _sub(cid, "pro"))
    assert _rename(client, headers).status_code == 200
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["access"] is True
    assert body["trialEndsAt"] is None


def test_essai_stripe_annule_sans_carte_puis_lecture_seule(
    client, stripe_on, monkeypatch, db_sessionmaker
):
    headers = register(client)
    cid = _company_id(client, headers)
    sub = {**_sub(cid, "pro", status="trialing"), "trial_end": 1_800_000_000}
    _send(client, monkeypatch, "customer.subscription.created", sub)
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "pro"
    assert body["trialEndsAt"].startswith("2027-01-15T08:00:00")

    # Fin d'essai sans moyen de paiement : Stripe annule, l'essai est échu.
    _send(client, monkeypatch, "customer.subscription.deleted", {**sub, "status": "canceled"})
    _expire_trial(db_sessionmaker, cid)
    # Retour à l'offre gratuite : le service reste utilisable.
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "gratuit"
    assert body["access"] is True
    assert _rename(client, headers).status_code == 200


def test_impaye_apres_essai_repasse_en_gratuit(client, stripe_on, monkeypatch, db_sessionmaker):
    headers = register(client)
    cid = _company_id(client, headers)
    _send(client, monkeypatch, "customer.subscription.created", _sub(cid, "pro"))
    _expire_trial(db_sessionmaker, cid)
    assert _rename(client, headers).status_code == 200

    _send(client, monkeypatch, "customer.subscription.updated", _sub(cid, "pro", status="unpaid"))
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "gratuit"
    assert _rename(client, headers).status_code == 200


def test_espace_supplementaire_couvert_par_l_offre_pro(
    client, stripe_on, monkeypatch, db_sessionmaker
):
    headers = register(client)
    cid = _company_id(client, headers)
    _send(client, monkeypatch, "customer.subscription.created", _sub(cid, "pro"))
    r = client.post("/api/v1/companies", json={"name": "Filiale"}, headers=headers)
    assert r.status_code == 201, r.text
    second = r.json()["id"]
    _expire_trial(db_sessionmaker, second)

    second_headers = {**headers, "X-Company-Id": str(second)}
    assert _rename(client, second_headers).status_code == 200
    plan = client.get("/api/v1/billing/plan", headers=second_headers).json()
    assert plan["features"]["internal_assistant"] is True
    assert client.get("/api/v1/assistant/threads", headers=second_headers).status_code == 200


def test_sans_stripe_jamais_bloque(client, db_sessionmaker):
    headers = register(client)
    _expire_trial(db_sessionmaker, _company_id(client, headers))
    assert _rename(client, headers).status_code == 200
    assert client.get("/api/v1/billing/plan", headers=headers).json()["access"] is True


class _FakeSubscriptions:
    """Stripe simulé pour un changement d'offre sur abonnement existant."""

    def __init__(self, pending_update=None, cancel_at_period_end=False):
        self.calls: list[dict] = []
        self._pending = pending_update
        self._cancel = cancel_at_period_end

    def retrieve(self, sub_id, api_key=None):
        return {
            "id": sub_id, "status": "active", "cancel_at_period_end": self._cancel,
            "items": {"data": [{"id": "si_1"}]},
        }

    def modify(self, sub_id, api_key=None, **kwargs):
        self.calls.append(kwargs)
        return {
            "id": sub_id,
            "pending_update": self._pending,
            "latest_invoice": {"hosted_invoice_url": "https://invoice.stripe.com/i/x"},
        }


def _with_subscription(client, headers, db_sessionmaker):
    _set_company(
        db_sessionmaker, _company_id(client, headers),
        stripe_subscription_id="sub_1", stripe_customer_id="cus_1", subscription_status="active",
    )


def test_changement_offre_encaisse_le_prorata(client, db_sessionmaker, stripe_on, monkeypatch):
    headers = register(client)
    _with_subscription(client, headers, db_sessionmaker)
    fake = _FakeSubscriptions()
    monkeypatch.setattr(stripe_billing.stripe, "Subscription", fake)
    monkeypatch.setattr(stripe_billing, "has_live_subscription", lambda c: True)
    monkeypatch.setattr(stripe_billing, "_price_id", lambda plan, interval: f"price_{plan}")
    r = client.post("/api/v1/billing/checkout", json={"plan": "pro"}, headers=headers)
    assert r.status_code == 200
    assert r.json()["url"] is None
    (call,) = fake.calls
    # Facturé tout de suite, et appliqué seulement si le paiement passe.
    assert call["proration_behavior"] == "always_invoice"
    assert call["payment_behavior"] == "pending_if_incomplete"
    assert call["items"] == [{"id": "si_1", "price": "price_pro"}]


def test_changement_offre_paiement_a_regler(client, db_sessionmaker, stripe_on, monkeypatch):
    headers = register(client)
    _with_subscription(client, headers, db_sessionmaker)
    fake = _FakeSubscriptions(pending_update={"expires_at": 1}, cancel_at_period_end=True)
    monkeypatch.setattr(stripe_billing.stripe, "Subscription", fake)
    monkeypatch.setattr(stripe_billing, "has_live_subscription", lambda c: True)
    monkeypatch.setattr(stripe_billing, "_price_id", lambda plan, interval: f"price_{plan}")
    r = client.post("/api/v1/billing/checkout", json={"plan": "pro"}, headers=headers)
    assert r.status_code == 200
    # Paiement non abouti : le client est envoyé sur la facture à régler.
    assert r.json()["url"] == "https://invoice.stripe.com/i/x"
    assert fake.calls[0] == {"cancel_at_period_end": False}


def test_webhook_mise_a_jour_en_attente_ne_change_pas_le_plan(client, stripe_on, monkeypatch):
    headers = register(client)
    cid = _company_id(client, headers)
    _send(client, monkeypatch, "customer.subscription.updated", _sub(cid, plan="pro"))
    # Mise à jour impayée : Stripe garde les anciens items, pending_update à part.
    pending = {**_sub(cid, plan="pro"), "pending_update": {"subscription_items": []}}
    _send(client, monkeypatch, "customer.subscription.updated", pending)
    assert client.get("/api/v1/billing/plan", headers=headers).json()["plan"] == "pro"


def test_return_base_suit_l_origine_hors_prod(monkeypatch):
    monkeypatch.setattr(stripe_billing.settings, "environment", "dev")
    monkeypatch.setattr(stripe_billing.settings, "frontend_url", "http://localhost:5173")
    assert stripe_billing.return_base("http://192.168.1.20:5173") == "http://192.168.1.20:5173"
    assert stripe_billing.return_base("javascript:alert(1)") == "http://localhost:5173"
    assert stripe_billing.return_base(None) == "http://localhost:5173"
    monkeypatch.setattr(stripe_billing.settings, "environment", "prod")
    monkeypatch.setattr(stripe_billing.settings, "frontend_url", "https://quotra.fr")
    assert stripe_billing.return_base("https://evil.example") == "https://quotra.fr"
