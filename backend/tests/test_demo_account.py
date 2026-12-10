"""Compte démo public : lecture seule côté serveur et jamais bloqué par les échecs."""

from app.config import settings
from tests.conftest import register

DEMO_EMAIL = settings.demo_account_email


def test_compte_demo_en_lecture_seule(client):
    # Même propriétaire de son entreprise, le compte démo ne modifie rien.
    headers = register(client, email=DEMO_EMAIL, legal=False)

    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200

    refus = [
        client.post("/api/v1/companies", json={"name": "Squat"}, headers=headers),
        client.patch("/api/v1/auth/me", json={"first_name": "Pirate"}, headers=headers),
        client.post("/api/v1/auth/logout-all", headers=headers),
        client.request(
            "DELETE", "/api/v1/auth/me", json={"password": "motdepasse12!"}, headers=headers
        ),
        client.post(
            "/api/v1/widget/preview/message", json={"message": "Bonjour"}, headers=headers
        ),
    ]
    for r in refus:
        assert r.status_code == 403, (r.request.method, r.request.url, r.text)
        assert r.json() == {"code": 11008}

    # Le compte existe toujours et sa session reste valide.
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200


def test_compte_demo_jamais_bloque(client):
    register(client, email=DEMO_EMAIL, legal=False)
    for _ in range(8):
        r = client.post(
            "/api/v1/auth/login", json={"email": DEMO_EMAIL, "password": "mauvais-mdp"}
        )
        assert r.status_code == 401
    r = client.post("/api/v1/auth/login", json={"email": DEMO_EMAIL, "password": "motdepasse12!"})
    assert r.status_code == 200, r.text


def test_compte_normal_toujours_bloque(client):
    register(client, email="bob@acme.fr", legal=False)
    for _ in range(5):
        client.post("/api/v1/auth/login", json={"email": "bob@acme.fr", "password": "mauvais"})
    r = client.post("/api/v1/auth/login", json={"email": "bob@acme.fr", "password": "motdepasse12!"})
    assert r.status_code == 429
