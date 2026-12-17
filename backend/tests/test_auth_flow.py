
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401
from app.database import Base, get_db
from app.main import app
from tests.conftest import drop_test_tables, signup, make_test_engine


@pytest.fixture
def client():
    try:
        engine = make_test_engine()
        engine.connect().close()
    except Exception:
        pytest.skip("MySQL de test indisponible")

    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    yield TestClient(app)
    app.dependency_overrides.clear()
    drop_test_tables(engine)


def _register(client, email="alice@acme.fr", password="motdepasse1234!"):
    return client.post(
        "/api/v1/auth/register",
        json={"accept_terms": True, "email": email, "password": password, "company_name": "Acme"},
    )


def test_register_then_me(client):
    headers = signup(client, "alice@acme.fr")
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    body = me.json()
    assert body["email"] == "alice@acme.fr"
    assert body["memberships"][0]["role"] == "owner"
    assert body["memberships"][0]["company"]["name"] == "Acme"


def test_login_returns_token(client):
    signup(client, "alice@acme.fr")
    r = client.post(
        "/api/v1/auth/login", json={"email": "alice@acme.fr", "password": "motdepasse1234!"}
    )
    assert r.status_code == 200
    assert r.json()["token_type"] == "bearer"


# Audit C2 : inscription et connexion ne révèlent pas si une adresse a un compte.
def test_register_ne_revele_pas_un_compte_existant(client, monkeypatch):
    from app.email import notifications

    sent = []
    monkeypatch.setattr(notifications, "send_in_background", lambda **kw: sent.append(kw))
    first, second = _register(client), _register(client, password="autremotdepasse1234!")
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json() == {"verification_required": True}
    assert "access_token" not in first.text
    assert [m["subject"] for m in sent] == [
        "Bienvenue sur Quottra — confirmez votre adresse", "Vous avez déjà un compte Quottra",
    ]
    # Ni le mot de passe d'origine ni celui de la seconde inscription n'ouvrent de session
    # tant que l'adresse n'est pas confirmée : même 401 qu'un compte inexistant.
    for email, password in (("alice@acme.fr", "motdepasse1234!"), ("alice@acme.fr", "autremotdepasse1234!"),
                            ("inconnu@acme.fr", "motdepasse1234!")):
        r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
        assert (r.status_code, r.json()) == (401, {"code": 10004})


def test_login_wrong_password_rejected(client):
    signup(client, "alice@acme.fr")
    r = client.post("/api/v1/auth/login", json={"email": "alice@acme.fr", "password": "faux"})
    assert r.status_code == 401


def test_me_requires_authentication(client):
    assert client.get("/api/v1/auth/me").status_code == 401
