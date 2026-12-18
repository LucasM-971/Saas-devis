
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401
from app.database import get_db
from app.main import app
from tests.conftest import prepare_test_tables, reset_test_tables, signup, make_test_engine


@pytest.fixture
def client():
    try:
        engine = make_test_engine()
        engine.connect().close()
    except Exception:
        pytest.skip("MySQL de test indisponible")

    prepare_test_tables(engine)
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
    reset_test_tables(engine)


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


# Une adresse déjà inscrite reçoit un 409 explicite, sans e-mail de réinitialisation.
def test_register_signale_un_compte_existant(client, monkeypatch):
    from app.email import notifications

    sent = []
    monkeypatch.setattr(notifications, "send_in_background", lambda **kw: sent.append(kw))
    first, second = _register(client), _register(client, password="autremotdepasse1234!")
    assert first.status_code == 202
    assert first.json() == {"verification_required": True}
    assert (second.status_code, second.json()) == (409, {"code": 10005})
    assert [m["subject"] for m in sent] == ["Bienvenue sur Quottra — confirmez votre adresse"]
    # Pas de session tant que l'adresse n'est pas confirmée.
    for password in ("motdepasse1234!", "autremotdepasse1234!"):
        r = client.post("/api/v1/auth/login", json={"email": "alice@acme.fr", "password": password})
        assert (r.status_code, r.json()) == (401, {"code": 10004})


def test_login_wrong_password_rejected(client):
    signup(client, "alice@acme.fr")
    r = client.post("/api/v1/auth/login", json={"email": "alice@acme.fr", "password": "faux"})
    assert r.status_code == 401


def test_me_requires_authentication(client):
    assert client.get("/api/v1/auth/me").status_code == 401
