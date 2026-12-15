"""Formulaire de contact du dashboard."""

import app.api.v1.contact as contact_api
from app.config import settings
from app.core.rate_limit import reset_all_limiters
from tests.conftest import register

BODY = {"topic": "bug", "subject": "Export PDF", "message": "Le PDF ne se télécharge pas <b>du tout</b>."}


def test_contact_envoie_au_support(client, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: sent.append(kw))
    headers = register(client)

    r = client.post("/api/v1/contact", json=BODY, headers=headers)

    assert r.status_code == 204, r.text
    assert len(sent) == 1
    assert sent[0]["to"] == settings.support_email
    assert sent[0]["reply_to"] == "alice@acme.fr"
    assert sent[0]["subject"] == "Demande de contact — Quottra"
    assert "&lt;b&gt;du tout&lt;/b&gt;" in sent[0]["html"]


def test_contact_exige_une_connexion(client):
    assert client.post("/api/v1/contact", json=BODY).status_code == 401


def test_contact_valide_le_message(client, monkeypatch):
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: None)
    headers = register(client)
    assert client.post("/api/v1/contact", json={**BODY, "message": "court"}, headers=headers).status_code == 422
    assert client.post("/api/v1/contact", json={**BODY, "topic": "x"}, headers=headers).status_code == 422


def test_contact_limite_le_debit(client, monkeypatch):
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: None)
    headers = register(client)
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_limiters()
    codes = [client.post("/api/v1/contact", json=BODY, headers=headers).status_code for _ in range(6)]
    assert codes == [204] * 5 + [429]
