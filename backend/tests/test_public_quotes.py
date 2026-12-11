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


def test_jeton_stocke_hache_et_consultation(client, db_sessionmaker, monkeypatch):
    _, quote_id, token = _envoyer(client, monkeypatch)
    check = db_sessionmaker()
    stored = check.get(Quote, int(quote_id)).public_token_hash
    check.close()
    assert stored and token not in stored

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
