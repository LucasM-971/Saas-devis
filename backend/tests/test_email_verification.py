"""Vérification d'adresse e-mail et plafonds d'envoi (anti-spam)."""

import app.api.v1.auth as auth_api
import app.api.v1.quotes as quotes_api
from app.config import settings
from app.core.security import create_email_verification_token
from tests.conftest import register

BODY = {
    "clientName": "Alice Martin",
    "clientEmail": "alice@example.fr",
    "clientAddress": "3 rue des Lilas, 69001 Lyon",
    "vatRate": 0.2,
    "lines": [{"label": "Peinture murs", "quantity": 24, "unitPrice": 45, "unit": "m2"}],
}


def _fake_envoi(monkeypatch) -> None:
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda q, c, template=None: b"%PDF")
    monkeypatch.setattr(quotes_api, "send_quote_email", lambda q, c, pdf, **kw: None)


def _devis_pret(client, headers) -> str:
    quote_id = client.post("/api/v1/quotes", json=BODY, headers=headers).json()["id"]
    r = client.patch(f"/api/v1/quotes/{quote_id}/status", json={"status": "pret"}, headers=headers)
    assert r.status_code == 200
    return quote_id


def _user_id(client, headers) -> int:
    return client.get("/api/v1/auth/me", headers=headers).json()["id"]


def test_inscription_envoie_le_lien_de_verification(client, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(auth_api.notifications, "send_in_background", lambda **kw: sent.append(kw))
    headers = register(client, legal=False, verified=False)

    assert len(sent) == 1
    assert sent[0]["to"] == "alice@acme.fr"
    assert "/verify-email#token=" in sent[0]["html"]
    assert client.get("/api/v1/auth/me", headers=headers).json()["email_verified"] is False


def test_envoi_de_devis_exige_une_adresse_verifiee(client, monkeypatch):
    _fake_envoi(monkeypatch)
    headers = register(client, verified=False)
    quote_id = _devis_pret(client, headers)

    r = client.post(f"/api/v1/quotes/{quote_id}/send", headers=headers)
    assert r.status_code == 403
    assert r.json() == {"code": 10014}

    token = create_email_verification_token(_user_id(client, headers), "alice@acme.fr")
    assert client.post("/api/v1/auth/verify-email", json={"token": token}).status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).json()["email_verified"] is True
    assert client.post(f"/api/v1/quotes/{quote_id}/send", headers=headers).status_code == 200


def test_invitation_exige_une_adresse_verifiee(client):
    headers = register(client, verified=False)
    r = client.post("/api/v1/invitations", json={"email": "bob@acme.fr"}, headers=headers)
    assert r.status_code == 403
    assert r.json() == {"code": 10014}


def test_jetons_invalides_refuses(client):
    headers = register(client, legal=False, verified=False)
    user_id = _user_id(client, headers)
    valide = create_email_verification_token(user_id, "alice@acme.fr")
    _, expires, signature = valide.split(".")
    for token in (
        "n'importe quoi",
        create_email_verification_token(user_id, "autre@acme.fr"),  # autre adresse
        f"{user_id + 1}.{expires}.{signature}",  # id modifié
        f"{user_id}.{int(expires) + 10}.{signature}",  # expiration prolongée
        f"{user_id}.1000.{signature}",  # expiré
    ):
        r = client.post("/api/v1/auth/verify-email", json={"token": token})
        assert r.status_code == 400, token
        assert r.json() == {"code": 10006}
    # Un jeton de vérification n'ouvre jamais de session.
    r = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {valide}"})
    assert r.status_code == 401


def test_renvoi_du_lien_limite(client, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(auth_api, "send_email", lambda **kw: sent.append(kw))
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    headers = register(client, legal=False, verified=False)
    sent.clear()

    codes = [
        client.post("/api/v1/auth/verify-email/resend", headers=headers).status_code
        for _ in range(4)
    ]
    assert codes == [204, 204, 204, 429]
    assert len(sent) == 3


def test_renvoi_inutile_si_deja_verifie(client, monkeypatch):
    headers = register(client, legal=False)
    sent: list[dict] = []
    monkeypatch.setattr(auth_api, "send_email", lambda **kw: sent.append(kw))
    assert client.post("/api/v1/auth/verify-email/resend", headers=headers).status_code == 204
    assert sent == []


def test_plafond_quotidien_d_invitations(client, monkeypatch):
    monkeypatch.setattr(settings, "daily_invitations_per_company", 1)
    # Le plafond quotidien est testé indépendamment de la limite d'utilisateurs de l'offre.
    monkeypatch.setattr("app.api.v1.invitations.seat_limit", lambda plan: 99)
    headers = register(client)
    r = client.post("/api/v1/invitations", json={"email": "bob@acme.fr"}, headers=headers)
    assert r.status_code == 201, r.text
    r = client.post("/api/v1/invitations", json={"email": "carol@acme.fr"}, headers=headers)
    assert r.status_code == 429
    assert r.json() == {"code": 12005}


def test_plafond_quotidien_de_devis_envoyes(client, monkeypatch):
    _fake_envoi(monkeypatch)
    monkeypatch.setattr(settings, "daily_quote_emails_per_company", 1)
    headers = register(client)
    premier, second = _devis_pret(client, headers), _devis_pret(client, headers)

    assert client.post(f"/api/v1/quotes/{premier}/send", headers=headers).status_code == 200
    r = client.post(f"/api/v1/quotes/{second}/send", headers=headers)
    assert r.status_code == 429
    assert r.json() == {"code": 12005}
