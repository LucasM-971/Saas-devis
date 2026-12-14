"""Paiement des factures par carte via Stripe Connect (Stripe simulé, aucun appel réseau)."""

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


def _connect(client, headers, monkeypatch, ready=True):
    monkeypatch.setattr(stripe_connect.stripe.Account, "create", lambda **kw: {"id": ACCOUNT})
    monkeypatch.setattr(stripe_connect.stripe.AccountLink, "create",
                        lambda **kw: {"url": "https://connect.stripe.test/onboarding"})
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
            "amount_total": cents,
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
    r = client.get(f"/api/v1/public/invoices/{invoice['paymentToken']}")
    assert r.status_code == 200 and r.json()["cardPayment"] is False
    assert client.post(f"/api/v1/public/invoices/{invoice['paymentToken']}/checkout").status_code == 409


def test_parcours_complet_paiement_par_carte(client, stripe_on, monkeypatch):
    headers = register(client)
    status = _connect(client, headers, monkeypatch)
    assert status == {"available": True, "linked": True, "ready": True, "feePercent": 1.5}
    invoice = _invoice(client, headers)
    token = invoice["paymentToken"]
    assert token

    public = client.get(f"/api/v1/public/invoices/{token}").json()
    assert public["state"] == "a_payer" and public["amountDue"] == 1200 and public["cardPayment"]
    assert client.get("/api/v1/public/invoices/inconnu").status_code == 404

    created = {}

    def fake_session(**kw):
        created.update(kw)
        return {"url": "https://checkout.stripe.test/s"}

    monkeypatch.setattr(stripe_connect.stripe.checkout.Session, "create", fake_session)
    r = client.post(f"/api/v1/public/invoices/{token}/checkout")
    assert r.json()["url"] == "https://checkout.stripe.test/s"
    assert created["stripe_account"] == ACCOUNT
    assert created["line_items"][0]["price_data"]["unit_amount"] == 120000
    assert created["payment_intent_data"]["application_fee_amount"] == 1800

    company_id = client.get("/api/v1/companies/current", headers=headers).json()["id"]
    # Paiement venu d'un autre compte connecté : ignoré.
    _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000, account="acct_pirate", event_id="evt_0"))
    assert client.get("/api/v1/invoices", headers=headers).json()[0]["status"] == "emise"

    assert _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000)).status_code == 200
    _send(client, monkeypatch, _paid_event(invoice["id"], company_id, 120000, event_id="evt_2"))  # rejoué
    paid = client.get("/api/v1/invoices", headers=headers).json()[0]
    assert paid["status"] == "payee" and paid["paidAmount"] == 1200
    assert len(paid["payments"]) == 1 and paid["payments"][0]["method"] == "carte"
    assert client.get(f"/api/v1/public/invoices/{token}").json()["state"] == "payee"
    assert client.post(f"/api/v1/public/invoices/{token}/checkout").status_code == 409


def test_compte_non_active_et_mise_a_jour_par_webhook(client, stripe_on, monkeypatch):
    headers = register(client)
    assert _connect(client, headers, monkeypatch, ready=False)["ready"] is False
    _send(client, monkeypatch, {"id": "evt_a", "type": "account.updated",
                                "data": {"object": {"id": ACCOUNT, "charges_enabled": True}}})
    assert client.get("/api/v1/billing/connect", headers=headers).json()["ready"] is True


def test_webhook_signature_invalide(client, stripe_on):
    r = client.post("/api/v1/billing/connect/webhook", content=b"{}", headers={"Stripe-Signature": "bad"})
    assert r.status_code == 400


def test_lien_carte_dans_le_pdf_et_le_snapshot(client, stripe_on, monkeypatch):
    headers = register(client)
    _connect(client, headers, monkeypatch)
    invoice = _invoice(client, headers)
    from app.models import Company, Invoice
    from app.services.invoice_pdf import render_invoice_html

    company = Company(name="Acme", stripe_connect_account_id=ACCOUNT, stripe_connect_ready=True,
                      vat_exempt=False)
    inv = Invoice(reference="FAC-1", kind="final", status="issued", amount=100,
                  issued_on=__import__("datetime").date.today(), payment_token=invoice["paymentToken"])
    html = render_invoice_html(inv, None, company)
    assert f"/payer/{invoice['paymentToken']}" in html


def test_connect_non_active_sur_la_plateforme(client, stripe_on, monkeypatch):
    headers = register(client)

    def refuse(**kw):
        raise stripe_connect.stripe.InvalidRequestError(
            "You can only create new accounts if you've signed up for Connect, "
            "which you can learn how to do at https://stripe.com/docs/connect.", None,
        )

    monkeypatch.setattr(stripe_connect.stripe.Account, "create", refuse)
    r = client.post("/api/v1/billing/connect/onboard", headers=headers)
    assert r.status_code == 503 and r.json() == {"code": 12013}

    def other(**kw):
        raise stripe_connect.stripe.InvalidRequestError("Invalid email", "email")

    monkeypatch.setattr(stripe_connect.stripe.Account, "create", other)
    r = client.post("/api/v1/billing/connect/onboard", headers=headers)
    assert r.status_code == 502 and r.json() == {"code": 12014}
