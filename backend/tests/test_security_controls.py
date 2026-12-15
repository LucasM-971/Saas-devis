import io
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from zipfile import ZipFile

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.api.v1 import auth
from app.config import settings
from app.core.limits_store import reserve
from app.models import AuthSession, Company, LoginChallenge, Membership, RateLimitBucket, StripeEvent
from app.services.retention import purge
from app.services.send_caps import reserve_email
from app.services.sessions import cookie_name
from tests.conftest import register


def test_suspension_et_restitution(client, db_sessionmaker):
    headers = register(client)
    with db_sessionmaker() as db:
        membership = db.scalar(select(Membership))
        membership.status = "suspended"
        company_id = membership.company_id
        db.get(Company, company_id).plan = "entreprise"
        db.commit()
    assert client.get("/api/v1/quotes", headers=headers).status_code == 403
    assert client.get("/api/v1/auth/me", headers=headers).json()["memberships"] == []
    assert client.post("/api/v1/companies", headers=headers, json={"name": "Filiale"}).status_code == 403
    scoped = {**headers, "X-Company-Id": str(company_id)}
    for path in ("conversations/1/photos/1", "companies/current/export", "invoices/1/pdf"):
        assert client.get(f"/api/v1/{path}", headers=scoped).status_code == 403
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
    credentials = {"email": "alice@acme.fr", "password": "motdepasse1234!"}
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


def test_purge_garde_les_sessions_et_defis_valides(client, db_sessionmaker):
    headers = register(client)
    now = datetime.now(UTC).replace(tzinfo=None)
    past, future = now - timedelta(days=100), now + timedelta(minutes=5)
    with db_sessionmaker() as db:
        user_id = db.scalar(select(Membership.user_id))
        db.add_all([
            AuthSession(id="terminee", user_id=user_id, expires_at=past),
            RateLimitBucket(key="termine", hits=[], expires_at=past),
            StripeEvent(id="ancien", received_at=past),
            StripeEvent(id="recent", received_at=now),
        ])
        for key, expiry, used in (("a", past, None), ("b", future, now), ("c", future, None)):
            db.add(LoginChallenge(user_id=user_id, token_hash=key * 64, code_hash="0" * 64,
                                  purpose="login", expires_at=expiry, used_at=used))
        db.commit()
        report = purge(db, now=now)
        assert report.counts["defis_a2f"] == 2
        assert report.counts["sessions_expirees"] == 1
        assert report.counts["limites_expirees"] == 1
        assert report.counts["evenements_stripe"] == 1
        assert db.scalars(select(StripeEvent.id)).all() == ["recent"]
        assert db.scalars(select(LoginChallenge.token_hash)).all() == ["c" * 64]
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200


def test_reservations_de_quota_mysql_concurrentes(db_sessionmaker):
    def consume(i):
        return reserve(("test-shared", 2, 60), (f"request:{i}", 1, 60))

    with ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(consume, range(5)))
    assert results.count(None) == 2
    assert all(decision is None or decision[0] == "test-shared" for decision in results)
    with db_sessionmaker() as db:
        # Aucune clé éphémère créée pour les demandes refusées.
        assert sorted(len(b.hits) for b in db.scalars(select(RateLimitBucket))) == [1, 1, 2]


def test_quota_email_commun_aux_relances_sans_partager_la_cle_jwt(db_sessionmaker, monkeypatch):
    monkeypatch.setattr(settings, "daily_quote_emails_per_company", 1)
    reserve_email(38, idempotency_key="invoice:1:envoi")
    monkeypatch.setattr(settings, "secret_key", "cle-distincte-du-service-de-relance")
    with pytest.raises(HTTPException) as duplicate:
        reserve_email(38, idempotency_key="invoice:1:envoi")
    assert duplicate.value.status_code == 409
    with pytest.raises(HTTPException) as cap:
        reserve_email(38, idempotency_key="reminder:1:0")
    assert cap.value.status_code == 429
    reserve_email(39, idempotency_key="reminder:2:0")


def test_dernier_devis_du_mois_concurrent(client, monkeypatch):
    headers = register(client)
    monkeypatch.setattr("app.services.quota.monthly_quote_limit", lambda plan: 1)
    payload = {"clientName": "Client", "vatRate": 0.2,
               "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 100, "unit": "unit"}]}
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(client.post, "/api/v1/quotes", headers=headers, json=payload) for _ in range(2)]
    assert sorted(result.result().status_code for result in requests) == [201, 403]
    assert len(client.get("/api/v1/quotes", headers=headers).json()) == 1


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
    assert client.post("/api/v1/chat/message", json={**payload, "session_token": "é"}).status_code == 409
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
