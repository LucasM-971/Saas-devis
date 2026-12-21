"""Paiement des factures par carte via Stripe Connect (Stripe simulé, aucun appel réseau)."""

from types import SimpleNamespace

import pytest

from app.config import settings
from app.services import stripe_connect
from tests.conftest import register
from tests.test_invoices_extras import _invoice

ACCOUNT = "acct_artisan"


@pytest.fixture
def stripe_on(monkeypatch):
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_x")
    monkeypatch.setattr(settings, "stripe_connect_webhook_secret", "whsec_connect")
    monkeypatch.setattr(settings, "stripe_connect_fee_percent", 1.5)


def _fake_client(monkeypatch, create=None):
    """Remplace le client Stripe (Accounts v2) : création du compte et lien d'inscription."""
    calls = []

    def default_create(params):
        calls.append(params)
        return SimpleNamespace(id=ACCOUNT)

    core = SimpleNamespace(
        accounts=SimpleNamespace(create=create or default_create),
        account_links=SimpleNamespace(
            create=lambda params: SimpleNamespace(url="https://connect.stripe.test/onboarding")),
    )
    monkeypatch.setattr(stripe_connect, "_client", lambda: SimpleNamespace(v2=SimpleNamespace(core=core)))
    return calls


def _connect(client, headers, monkeypatch, ready=True):
    _fake_client(monkeypatch)
    monkeypatch.setattr(stripe_connect.stripe.Account, "retrieve",
                        lambda *a, **kw: {"id": ACCOUNT, "charges_enabled": ready})
    r = client.post("/api/v1/billing/connect/onboard", headers=headers)
    assert r.status_code == 200 and "onboarding" in r.json()["url"]
    return client.post("/api/v1/billing/connect/refresh", headers=headers).json()


def _paid_event(invoice_id, company_id, cents, intent="pi_1", account=ACCOUNT, event_id="evt_1"):
    return {
        "id": event_id, "type": "checkout.session.completed", "account": account,
        "data": {"object": {
            "mode": "payment", "payment_status": "paid", "payment_intent": intent,
            "amount_total": cents, "currency": "eur", "id": "cs_test",
            "metadata": {"invoice_id": str(invoice_id), "company_id": str(company_id)},
        }},
    }


def _send(client, monkeypatch, event):
    monkeypatch.setattr(stripe_connect.stripe.Webhook, "construct_event", lambda *a, **kw: event)
    return client.post("/api/v1/billing/connect/webhook", content=b"{}", headers={"Stripe-Signature": "t"})


def test_sans_stripe_rien_n_est_propose(client):
    headers = register(client)
    assert client.get("/api/v1/billing/connect", headers=headers).json()["available"] is False
    assert client.post("/api/v1/billing/connect/onboard", headers=headers).status_code == 404
    invoice = _invoice(client, headers)
    assert "paymentToken" not in invoice
    assert client.post(f"/api/v1/invoices/{invoice['id']}/payment-link", headers=headers).status_code == 404


def test_parcours_complet_paiement_par_carte(client, stripe_on, monkeypatch):
    headers = register(client)
    status = _connect(client, headers, monkeypatch)
    assert status == {"available": True, "linked": True, "ready": True, "feePercent": 1.5}
    invoice = _invoice(client, headers)
    assert "paymentToken" not in invoice
    path = f"/api/v1/invoices/{invoice['id']}/payment-link"
    old = client.post(path, headers=headers).json()["url"].split("/")[-1]
    token = client.post(path, headers=headers).json()["url"].split("/")[-1]
    assert client.get(f"/api/v1/public/invoices/{old}").status_code == 404
    assert token

    response = client.get(f"/api/v1/public/invoices/{token}")
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    public = response.json()
    assert set(public) == {"companyName", "reference", "amountDue"} and public["amountDue"] == 1200
    assert client.get("/api/v1/public/invoices/inconnu").status_code == 404

    created = {}

    def fake_session(**kw):
        created.update(kw)
        return {"id": "cs_test", "url": "https://checkout.stripe.test/s"}

    monkeypatch.setattr(stripe_connect.stripe.checkout.Session, "create", fake_session)
    r = client.post(f"/api/v1/public/invoices/{token}/checkout")
    assert r.json()["url"] == "https://checkout.stripe.test/s"
    first = created["idempotency_key"]
    assert client.post(f"/api/v1/public/invoices/{token}/checkout").status_code == 200
    assert first and first == created["idempotency_key"]
    assert token not in str(created)
    assert created["stripe_account"] == ACCOUNT
    assert created["line_items"][0]["price_data"]["unit_amount"] == 120000
    assert created["payment_intent_data"]["application_fee_amount"] == 1800

    company_id = client.get("/api/v1/companies/current", headers=headers).json()["id"]
    wrong = _paid_event(invoice["id"], company_id, 120000, event_id="evt_currency")
    wrong["data"]["object"]["currency"] = "usd"
    _send(client, monkeypatch, wrong)
    # Paiement venu d'un autre compte connecté : ignoré.
    _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000, account="acct_pirate", event_id="evt_0"))
    assert client.get("/api/v1/invoices", headers=headers).json()[0]["status"] == "emise"

    assert _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000)).status_code == 200
    assert _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000)).status_code == 200
    _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000, event_id="evt_2"))  # rejoué
    paid = client.get("/api/v1/invoices", headers=headers).json()[0]
    assert paid["status"] == "payee" and paid["paidAmount"] == 1200
    assert len(paid["payments"]) == 1 and paid["payments"][0]["method"] == "carte"
    assert client.get(f"/api/v1/public/invoices/{token}").status_code == 404
    assert client.post(f"/api/v1/public/invoices/{token}/checkout").status_code == 404


def test_compte_non_active_et_mise_a_jour_par_webhook(client, stripe_on, monkeypatch):
    headers = register(client)
    assert _connect(client, headers, monkeypatch, ready=False)["ready"] is False
    _send(client, monkeypatch, {"id": "evt_a", "type": "account.updated",
                                "data": {"object": {"id": ACCOUNT, "charges_enabled": True}}})
    assert client.get("/api/v1/billing/connect", headers=headers).json()["ready"] is True


def test_webhook_signature_invalide(client, stripe_on):
    r = client.post("/api/v1/billing/connect/webhook", content=b"{}", headers={"Stripe-Signature": "bad"})
    assert r.status_code == 400


def test_aucun_lien_carte_dans_le_pdf(client, stripe_on, monkeypatch):
    headers = register(client)
    _connect(client, headers, monkeypatch)
    invoice = _invoice(client, headers)
    from app.models import Company, Invoice
    from app.services.invoice_pdf import render_invoice_html

    company = Company(name="Acme", stripe_connect_account_id=ACCOUNT, stripe_connect_ready=True,
                      vat_exempt=False)
    inv = Invoice(reference="FAC-1", kind="final", status="issued", amount=100,
                  issued_on=__import__("datetime").date.today(), payment_token="empreinte")
    html = render_invoice_html(inv, None, company)
    assert "/payer/" not in html
    path = f"/api/v1/invoices/{invoice['id']}/payment-link"
    token = client.post(path, headers=headers).json()["url"].split("/")[-1]
    assert client.delete(path, headers=headers).status_code == 204
    for method, suffix in ((client.get, ""), (client.post, "/checkout")):
        assert method(f"/api/v1/public/invoices/{token}{suffix}").status_code == 404


def test_connect_non_active_sur_la_plateforme(client, stripe_on, monkeypatch):
    headers = register(client)

    def refuse(params):
        raise stripe_connect.stripe.InvalidRequestError(
            "You can only create new accounts if you've signed up for Connect, "
            "which you can learn how to do at https://stripe.com/docs/connect.", None,
        )

    _fake_client(monkeypatch, create=refuse)
    r = client.post("/api/v1/billing/connect/onboard", headers=headers)
    assert r.status_code == 503 and r.json() == {"code": 12013}

    def other(params):
        raise stripe_connect.stripe.InvalidRequestError("Invalid email", "email")

    _fake_client(monkeypatch, create=other)
    r = client.post("/api/v1/billing/connect/onboard", headers=headers)
    assert r.status_code == 502 and r.json() == {"code": 12014}


def test_checkout_simultane_et_perte_reponse(client, stripe_on, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    headers = register(client)
    _connect(client, headers, monkeypatch)
    invoice = _invoice(client, headers)
    path = f"/api/v1/invoices/{invoice['id']}/payment-link"
    token = client.post(path, headers=headers).json()["url"].split("/")[-1]
    sessions = {}
    calls = []

    def create(**kw):
        key = kw["idempotency_key"]
        calls.append(key)
        session = sessions.setdefault(key, {"url": "https://checkout.stripe.test/s", "id": "cs_1"})
        if len(calls) == 1:
            raise stripe_connect.stripe.APIConnectionError("simulé")
        return session

    monkeypatch.setattr(stripe_connect.stripe.checkout.Session, "create", create)
    url = f"/api/v1/public/invoices/{token}/checkout"
    assert client.post(url).status_code == 502
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(client.post, [url, url]))
    assert [r.status_code for r in results] == [200, 200]
    assert len(sessions) == 1
    monkeypatch.setattr(settings, "environment", "prod")
    assert client.post(url).status_code == 404
    assert client.get(url.removesuffix("/checkout")).status_code == 404


def test_compte_cree_avec_accounts_v2(client, stripe_on, monkeypatch):
    # Plateforme française : ni e-mail ni nom transmis en direct (jeton de compte exigé).
    headers = register(client)
    calls = _fake_client(monkeypatch)
    r = client.post("/api/v1/billing/connect/onboard", headers=headers)
    assert r.status_code == 200
    params = calls[0]
    assert params["dashboard"] == "express" and params["identity"] == {"country": "FR"}
    assert set(params["configuration"]) == {"merchant"}
    assert params["defaults"]["responsibilities"] == {"fees_collector": "stripe", "losses_collector": "stripe"}
    assert "contact_email" not in params and "display_name" not in params
