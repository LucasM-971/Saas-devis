"""E-mails du compte : bienvenue, alerte de connexion, A2F, mot de passe, journal."""

import re

import pytest
from sqlalchemy import select

import app.api.v1.auth as auth_api
from app.email import notifications
from app.models import PasswordResetToken
from tests.conftest import register


@pytest.fixture
def sent(monkeypatch):
    box: list[dict] = []
    def capture(**kw):
        box.append(kw)
        return True
    monkeypatch.setattr(notifications, "safe_send", capture)
    monkeypatch.setattr(notifications, "send_in_background", capture)
    monkeypatch.setattr(auth_api, "send_email", capture)
    return box


def _login(client, email="alice@acme.fr", password="motdepasse1234!"):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def _code(mail: dict) -> str:
    return re.search(r"\b(\d{6})\b", mail["html"]).group(1)


def test_inscription_envoie_un_mail_de_bienvenue(client, sent):
    register(client, legal=False, verified=False)
    assert len(sent) == 1
    assert "Bienvenue" in sent[0]["subject"]
    assert "/verify-email#token=" in sent[0]["html"]


def test_connexion_envoie_une_alerte_desactivable(client, sent):
    headers = register(client, legal=False)
    sent.clear()
    assert _login(client).status_code == 200
    assert len(sent) == 1 and "Nouvelle connexion" in sent[0]["subject"]

    client.patch("/api/v1/auth/me", json={"notification_prefs": {"login_alert": False}}, headers=headers)
    sent.clear()
    assert _login(client).status_code == 200
    assert sent == []


def test_a2f_activation_puis_connexion_par_code(client, sent):
    headers = register(client, legal=False)
    sent.clear()

    challenge = client.post("/api/v1/auth/2fa/setup", headers=headers).json()["challenge_token"]
    code = _code(sent[-1])
    r = client.post("/api/v1/auth/2fa/enable", json={"challenge_token": challenge, "code": "000000" if code != "000000" else "111111"}, headers=headers)
    assert r.status_code == 400
    r = client.post("/api/v1/auth/2fa/enable", json={"challenge_token": challenge, "code": code}, headers=headers)
    assert r.status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    assert "activée" in sent[-1]["subject"]

    # Le mot de passe seul ne suffit plus.
    r = _login(client)
    assert r.status_code == 200
    body = r.json()
    assert body["access_token"] is None and body["two_factor_required"] is True
    code = _code(sent[-1])
    r = client.post("/api/v1/auth/login/2fa", json={"challenge_token": body["challenge_token"], "code": code})
    assert r.status_code == 200 and r.json()["access_token"]
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/v1/auth/me", headers=headers).json()["two_factor_enabled"] is True
    # Code à usage unique.
    r = client.post("/api/v1/auth/login/2fa", json={"challenge_token": body["challenge_token"], "code": code})
    assert r.status_code == 400

    r = client.post("/api/v1/auth/2fa/disable", json={"password": "motdepasse1234!"}, headers=headers)
    assert r.status_code == 204
    assert _login(client).json()["access_token"]


def test_a2f_bloque_apres_cinq_essais(client, sent):
    headers = register(client, legal=False)
    challenge = client.post("/api/v1/auth/2fa/setup", headers=headers).json()["challenge_token"]
    code = _code(sent[-1])
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        client.post("/api/v1/auth/2fa/enable", json={"challenge_token": challenge, "code": wrong}, headers=headers)
    r = client.post("/api/v1/auth/2fa/enable", json={"challenge_token": challenge, "code": code}, headers=headers)
    assert r.status_code == 400


def test_reset_du_mot_de_passe_envoie_une_confirmation(client, sent, monkeypatch):
    register(client, legal=False)
    monkeypatch.setattr(auth_api.secrets, "token_urlsafe", lambda n: "jeton-de-test")
    assert client.post("/api/v1/auth/forgot-password", json={"email": "alice@acme.fr"}).status_code == 204
    sent.clear()
    r = client.post("/api/v1/auth/reset-password", json={"token": "jeton-de-test", "password": "nouveau-motdepasse"})
    assert r.status_code == 204
    assert len(sent) == 1 and "Mot de passe modifié" in sent[0]["subject"]


def test_journal_notifie_les_admins_abonnes_apres_commit(client, sent, monkeypatch):
    headers = register(client, legal=False)
    client.patch("/api/v1/auth/me", json={"notification_prefs": {"activity": True}}, headers=headers)
    sent.clear()
    body = {"clientName": "Bob", "clientEmail": "bob@example.fr", "vatRate": 0.2,
            "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 10, "unit": "m2"}]}
    # L'auteur de l'action n'est pas notifié de sa propre action.
    assert client.post("/api/v1/quotes", json=body, headers=headers).status_code in (200, 201)
    assert [m for m in sent if "Acme" in m["subject"]] == []


def test_a2f_code_en_attente_invalide_apres_reset_du_mot_de_passe(client, sent):
    headers = register(client, legal=False)
    setup = client.post("/api/v1/auth/2fa/setup", headers=headers).json()
    assert client.post(
        "/api/v1/auth/2fa/enable",
        json={**setup, "code": _code(sent[-1])},
        headers=headers,
    ).status_code == 204

    login = _login(client).json()
    old_code = _code(sent[-1])
    assert client.post("/api/v1/auth/forgot-password", json={"email": "alice@acme.fr"}).status_code == 204
    reset_token = sent[-1]["html"].split("/reset-password#token=")[1].split('"')[0]
    assert client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "password": "nouveau-motdepasse!"},
    ).status_code == 204

    assert client.post(
        "/api/v1/auth/login/2fa",
        json={"challenge_token": login["challenge_token"], "code": old_code},
    ).status_code == 400


def test_changement_email_par_code_envoye_a_la_nouvelle_adresse(client, sent):
    headers = register(client)
    sent.clear()
    r = client.post("/api/v1/auth/email/change", headers=headers,
                    json={"new_email": "bob@acme.fr", "password": "mauvais!"})
    assert r.status_code == 422
    r = client.post("/api/v1/auth/email/change", headers=headers,
                    json={"new_email": "Bob@Acme.fr", "password": "motdepasse1234!"})
    assert r.status_code == 200, r.text
    challenge = r.json()["challenge_token"]
    assert sent[-1]["to"] == "bob@acme.fr"
    code = _code(sent[-1])
    wrong = "000000" if code != "000000" else "111111"
    r = client.post("/api/v1/auth/email/confirm", headers=headers,
                    json={"challenge_token": challenge, "code": wrong})
    assert r.status_code == 400
    r = client.post("/api/v1/auth/email/confirm", headers=headers,
                    json={"challenge_token": challenge, "code": code})
    assert r.status_code == 204, r.text
    assert sent[-1]["to"] == "alice@acme.fr"
    assert "modifiée" in sent[-1]["subject"]
    # Ancien jeton révoqué ; connexion avec la nouvelle adresse.
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    r = _login(client, email="bob@acme.fr")
    assert r.status_code == 200, r.text
    assert _login(client).status_code == 401


def test_changement_email_refuse_une_adresse_deja_prise(client, sent):
    register(client, email="bob@acme.fr", company_name="Bob")
    headers = register(client)
    r = client.post("/api/v1/auth/email/change", headers=headers,
                    json={"new_email": "bob@acme.fr", "password": "motdepasse1234!"})
    assert r.status_code == 409


def test_retour_adresse_ne_reactive_pas_les_liens(client, sent):
    headers = register(client)
    root = "/api/v1/auth/"
    original = "alice@acme.fr"

    def link():
        assert client.post(root + "forgot-password", json={"email": original}).status_code == 204
        return sent[-1]["html"].split("/reset-password#token=")[1].split('"')[0]

    old = link()
    for address in ("bob@acme.fr", original):
        challenge = client.post(root + "email/change", headers=headers, json={
            "new_email": address, "password": "motdepasse1234!",
        }).json()
        code = _code(sent[-1])
        assert code not in sent[-1]["subject"]
        assert client.post(root + "email/confirm", headers=headers,
                           json={**challenge, "code": code}).status_code == 204
        headers = {"Authorization": "Bearer " + _login(client, address).json()["access_token"]}
        assert client.post(root + "reset-password/check", json={"token": old}).status_code == 400
    fresh = link()
    for token, expected in ((old, 400), (fresh, 204), (fresh, 400)):
        assert client.post(root + "reset-password", json={
            "token": token, "password": "mot-de-passe-nouveau!",
        }).status_code == expected


@pytest.mark.parametrize("first", ["forgot", "confirm"])
def test_course_changement_et_recuperation(client, sent, db_sessionmaker, first):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from sqlalchemy import event
    from app.models import User

    headers = register(client)
    root = "/api/v1/auth/"
    challenge = client.post(root+"email/change", headers=headers, json={
        "new_email": "bob@acme.fr", "password": "motdepasse1234!",
    }).json()
    code = _code(sent[-1])
    locked, release = Event(), Event()

    def hold(session, *_):
        relevant = (any(isinstance(x, PasswordResetToken) for x in session.new)
                    if first == "forgot" else any(isinstance(x, User) for x in session.dirty))
        if relevant:
            locked.set()
            assert release.wait(10)

    event.listen(db_sessionmaker, "before_flush", hold)
    actions = {
        "forgot": lambda: client.post(root+"forgot-password", json={"email": "alice@acme.fr"}),
        "confirm": lambda: client.post(root+"email/confirm", headers=headers, json={**challenge, "code": code}),
    }
    with ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(actions.pop(first))
        try:
            assert locked.wait(10)
            b = pool.submit(next(iter(actions.values())))
        finally:
            release.set()
        assert a.result().status_code == b.result().status_code == 204
    links = [m["html"].split("#token=")[1].split('"')[0] for m in sent if "/reset-password#token=" in m["html"]]
    assert len(links) == int(first == "forgot")
    for link in links:
        assert client.post(root+"reset-password/check", json={"token": link}).status_code == 400
