"""Lien public : le client accepte ou refuse son devis."""

from datetime import date, timedelta

import app.api.v1.public_quotes as public_api
import app.api.v1.quotes as quotes_api
from app.models import Quote
from tests.conftest import register
from tests.test_quote_send import FAKE_PDF, _quote_pret


def _envoyer(client, monkeypatch) -> tuple[dict, str, str]:
    captured: dict = {}
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda quote, company, template=None: FAKE_PDF)

    def fake_send(quote, company, pdf, **kwargs):
        captured["url"] = kwargs["respond_url"]

    monkeypatch.setattr(quotes_api, "send_quote_email", fake_send)
    monkeypatch.setattr(public_api, "send_in_background", lambda **kw: captured.setdefault("notif", kw))
    headers = register(client)
    quote_id = _quote_pret(client, headers)
    assert client.post(f"/api/v1/quotes/{quote_id}/send", headers=headers).status_code == 200
    token = captured["url"].rsplit("/d/", 1)[1]
    return headers, quote_id, token


def test_consultation(client, db_sessionmaker, monkeypatch):
    _, quote_id, token = _envoyer(client, monkeypatch)
    check = db_sessionmaker()
    assert check.get(Quote, int(quote_id)).public_token == token
    check.close()

    r = client.get(f"/api/v1/public/quotes/{token}")
    assert r.status_code == 200
    assert r.json()["state"] == "pending"
    assert r.json()["hasPdf"] is True
    pdf = client.get(f"/api/v1/public/quotes/{token}/pdf")
    assert pdf.content == FAKE_PDF


def test_jeton_inconnu_404(client):
    assert client.get("/api/v1/public/quotes/nimporte-quoi").status_code == 404


def test_acceptation_exige_la_case(client, monkeypatch):
    _, _, token = _envoyer(client, monkeypatch)
    r = client.post(f"/api/v1/public/quotes/{token}/accept", json={"agreed": False})
    assert r.status_code == 422


def test_acceptation_met_a_jour_le_devis(client, db_sessionmaker, monkeypatch):
    headers, quote_id, token = _envoyer(client, monkeypatch)
    r = client.post(f"/api/v1/public/quotes/{token}/accept", json={"agreed": True})
    assert r.status_code == 200
    assert r.json()["state"] == "accepted"

    q = client.get("/api/v1/quotes", headers=headers).json()[0]
    assert q["status"] == "accepte"
    assert q["customerDecisionAt"]

    # Une seule réponse possible.
    again = client.post(f"/api/v1/public/quotes/{token}/reject", json={})
    assert again.status_code == 409


def test_refus_avec_motif(client, monkeypatch):
    headers, _, token = _envoyer(client, monkeypatch)
    r = client.post(f"/api/v1/public/quotes/{token}/reject", json={"reason": "Trop cher"})
    assert r.status_code == 200
    q = client.get("/api/v1/quotes", headers=headers).json()[0]
    assert q["customerRejectionReason"] == "Trop cher"


def test_devis_perime_ne_peut_plus_etre_accepte(client, db_sessionmaker, monkeypatch):
    _, quote_id, token = _envoyer(client, monkeypatch)
    s = db_sessionmaker()
    s.get(Quote, int(quote_id)).valid_until = date.today() - timedelta(days=1)
    s.commit()
    s.close()
    assert client.get(f"/api/v1/public/quotes/{token}").json()["state"] == "expired"
    r = client.post(f"/api/v1/public/quotes/{token}/accept", json={"agreed": True})
    assert r.status_code == 409


def test_lien_partage_sans_email_client(client, db_sessionmaker, monkeypatch):
    monkeypatch.setattr(public_api, "render_quote_pdf", lambda quote, company, template=None: FAKE_PDF)
    monkeypatch.setattr(public_api, "send_in_background", lambda **kw: None)
    sent = []
    monkeypatch.setattr(public_api, "_confirm_to_client", lambda q, c: sent.append(q.customer_email))
    headers = register(client)
    body = {"clientName": "Bob", "vatRate": 0.2,
            "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 100, "unit": "unit"}]}
    quote_id = client.post("/api/v1/quotes", json=body, headers=headers).json()["id"]

    # Pas encore validé : refusé.
    assert client.post(f"/api/v1/quotes/{quote_id}/share-link", headers=headers).status_code == 409
    client.patch(f"/api/v1/quotes/{quote_id}/status", json={"status": "pret"}, headers=headers)
    r = client.post(f"/api/v1/quotes/{quote_id}/share-link", headers=headers)
    assert r.status_code == 200
    url = r.json()["url"]
    # Le lien est stable : le recopier ne l'invalide pas.
    assert client.post(f"/api/v1/quotes/{quote_id}/share-link", headers=headers).json()["url"] == url
    token = url.rsplit("/d/", 1)[1]

    # Adresse manquante : le client doit la saisir.
    r = client.post(f"/api/v1/public/quotes/{token}/accept", json={"agreed": True})
    assert r.status_code == 422

    info = {"firstName": "Bob", "lastName": "Durand", "email": "bob@example.fr",
            "address": "1 rue Haute, 75001 Paris"}
    r = client.post(f"/api/v1/public/quotes/{token}/accept", json={"agreed": True, "customer": info})
    assert r.status_code == 200
    assert r.json()["customer"]["address"] == info["address"]

    s = db_sessionmaker()
    q = s.get(Quote, int(quote_id))
    assert q.status == "accepted"
    assert q.customer_email == "bob@example.fr"
    assert q.sent_pdf == FAKE_PDF
    s.close()
    assert sent == ["bob@example.fr"]
