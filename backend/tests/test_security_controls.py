import io
import json
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZipFile

from sqlalchemy import select

from app.api.v1 import auth
from app.config import settings
from app.core.limits_store import reserve
from app.models import Company, Membership
from app.services.sessions import cookie_name
from tests.conftest import register


def test_suspension_et_restitution(client, db_sessionmaker):
    headers = register(client)
    with db_sessionmaker() as db:
        membership = db.scalar(select(Membership))
        membership.status = "suspended"
        company_id = membership.company_id
        db.commit()
    assert client.get("/api/v1/quotes", headers=headers).status_code == 403
    with db_sessionmaker() as db:
        db.scalar(select(Membership)).status = "active"
        db.get(Company, company_id).is_active = False
        db.commit()
    assert client.get("/api/v1/quotes", headers=headers).status_code == 403
    result = client.get("/api/v1/companies/current/export?archive=true", headers=headers)
    assert result.status_code == 200 and result.headers["cache-control"] == "no-store"
    with ZipFile(io.BytesIO(result.content)) as bundle:
        data = json.loads(bundle.read("donnees.json"))
    assert data["company"]["id"] == str(company_id)
    assert "invoices" in data and "photos" in data


def test_cookie_et_deconnexion_par_appareil(client):
    register(client)
    credentials = {"email": "alice@acme.fr", "password": "motdepasse12!"}
    another_device = client.post("/api/v1/auth/login", json=credentials).json()["access_token"]
    browser = {"Origin": settings.frontend_url, "X-Session-Mode": "cookie"}
    login = client.post("/api/v1/auth/login", headers=browser, json=credentials)
    cookie = login.cookies.get(cookie_name())
    assert login.status_code == 200 and cookie and login.json()["access_token"] is None
    assert "HttpOnly" in login.headers["set-cookie"] and "SameSite=strict" in login.headers["set-cookie"]
    assert client.patch("/api/v1/auth/me", json={"first_name": "Alice"}).status_code == 403
    assert client.patch("/api/v1/auth/me", headers=browser, json={"first_name": "Alice"}).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=browser).status_code == 204
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {cookie}"}).status_code == 401
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {another_device}"}).status_code == 200


def test_reservations_de_quota_mysql_concurrentes(db_sessionmaker):
    def consume(i):
        return reserve(("test-shared", 2, 60), (f"request:{i}", 1, 60))

    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(consume, range(5)))
    assert results.count(None) == 2
    assert all(decision is None or decision[0] == "test-shared" for decision in results)


def test_un_seul_reset_concurrent(client, monkeypatch):
    register(client)
    messages = []
    monkeypatch.setattr(auth, "send_email", lambda **message: messages.append(message))
    for _ in range(2):
        assert client.post("/api/v1/auth/forgot-password", json={"email": "alice@acme.fr"}).status_code == 204
    tokens = [message["html"].split("#token=", 1)[1].split('"', 1)[0] for message in messages]

    def reset(token):
        return client.post("/api/v1/auth/reset-password", json={"token": token, "password": "un-nouveau-secret!"})

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(response.status_code for response in pool.map(reset, tokens)) == [204, 400]


def test_reprise_chat_et_export_sans_secret(client):
    headers = register(client)
    company = client.get("/api/v1/companies/current", headers=headers).json()["publicId"]
    session = client.post("/api/v1/chat/session", json={"company_public_id": company}).json()
    payload = {"company_public_id": company, "message": "Bonjour", **session}
    assert client.post("/api/v1/chat/message", json=payload).status_code == 200
    assert client.post("/api/v1/chat/message", json={**payload, "session_token": None}).status_code == 409
    exported = client.get("/api/v1/companies/current/export", headers=headers).json()
    assert len(exported["conversations"]) == 1
    assert "session_uid" not in exported["conversations"][0]


def test_import_interrompt_extraction_trop_longue(client):
    headers = register(client)
    response = client.post(
        "/api/v1/quotes/import", headers=headers,
        files={"file": ("devis.txt", b"texte\n" * 20000, "text/plain")},
    )
    assert response.status_code == 400
