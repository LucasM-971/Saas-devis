"""Console d'administration : provisionnement et authentification renforcée."""

import re
from datetime import timedelta

from app.api.v1.admin import parse_location
from app.config import settings
from app.email import notifications
from app.models import Company

from tests.conftest import register


def _admin_login(client, monkeypatch, headers):
    profile = client.get("/api/v1/auth/me", headers=headers).json()
    monkeypatch.setattr(settings, "superadmin_user_ids", str(profile["id"]))
    mail = {}
    monkeypatch.setattr(notifications, "safe_send", lambda **kwargs: mail.update(kwargs) or True)
    challenge = client.post("/api/v1/auth/2fa/setup", headers=headers).json()
    code = re.search(r"\b([0-9]{6})\b", mail["html"])[1]
    assert client.post("/api/v1/auth/2fa/enable", headers=headers, json={**challenge, "code": code}).status_code == 204
    login = client.post("/api/v1/auth/login", json={"email": profile["email"], "password": "motdepasse1234!"}).json()
    code = re.search(r"\b([0-9]{6})\b", mail["html"])[1]
    result = client.post("/api/v1/auth/login/2fa", json={"challenge_token": login["challenge_token"], "code": code})
    assert result.status_code == 200
    return {"Authorization": f"Bearer {result.json()['access_token']}"}


def test_parse_location():
    assert parse_location("1 rue de la Paix, 75002 Paris") == ("75", "Paris")
    assert parse_location("Route 97400 Saint-Denis") == ("974", "Saint-Denis")
    assert parse_location("sans code") == (None, None)
    assert parse_location(None) == (None, None)


def test_overview_cache_aux_autres_comptes(client):
    headers = register(client, email="alice@acme.fr")
    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 404
    assert client.get("/api/v1/admin/overview").status_code == 401
    assert client.get("/api/v1/admin/data?dataset=users", headers=headers).status_code == 404


def test_overview_desactive_sans_config(client, monkeypatch):
    monkeypatch.setattr(settings, "superadmin_user_ids", "")
    headers = register(client, email="boss@quotra.com", company_name="Moi")
    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 404


def test_overview_donnees_et_alertes(client, monkeypatch, db_sessionmaker):
    admin = _admin_login(client, monkeypatch, register(client, email="BOSS@quotra.com", company_name="Moi"))
    register(client, email="alice@acme.fr", company_name="Acme")
    register(client, email="bob@bati.fr", company_name="Bati")

    with db_sessionmaker() as db:
        acme = db.query(Company).filter_by(name="Acme").one()
        acme_id = acme.id
        acme.subscription_status = "past_due"
        bati = db.query(Company).filter_by(name="Bati").one()
        bati.trial_ends_at = bati.created_at + timedelta(hours=30)
        db.commit()

    r = client.get("/api/v1/admin/overview", headers=admin)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["totals"]["companies"] == 3
    assert data["totals"]["paymentFailed"] == 1
    assert data["byDepartment"]["75"] == 3
    kinds = {(a["companyName"], a["kind"]) for a in data["alerts"]}
    assert ("Acme", "payment_failed") in kinds
    assert ("Bati", "trial_ending") in kinds
    assert ("Moi", "new_signup") in kinds
    assert data["alerts"][0]["severity"] == "critical"
    acme_row = next(c for c in data["companies"] if c["name"] == "Acme")
    assert acme_row["ownerEmail"] == "alice@acme.fr"
    assert acme_row["city"] == "Paris"

    users = client.get("/api/v1/admin/data?dataset=users&page_size=2", headers=admin)
    assert users.status_code == 200, users.text
    assert users.json()["total"] == 3
    assert len(users.json()["items"]) == 2
    assert "password_hash" not in users.json()["columns"]
    for dataset in ("quotes", "invoices"):
        columns = client.get(f"/api/v1/admin/data?dataset={dataset}", headers=admin).json()["columns"]
        assert not {"public_token", "payment_token", "sent_pdf", "accepted_pdf", "document_pdf"}.intersection(columns)
    company = client.get(f"/api/v1/admin/data?dataset=users&company_id={acme_id}", headers=admin)
    assert company.status_code == 200, company.text
    assert [item["email"] for item in company.json()["items"]] == ["alice@acme.fr"]
    assert client.get("/api/v1/admin/data?dataset=unknown", headers=admin).status_code == 404


def test_me_indique_superadmin(client, monkeypatch):
    moi = register(client, email="boss@quotra.com", company_name="Moi")
    autre = register(client, email="alice@acme.fr")
    stronger = _admin_login(client, monkeypatch, moi)
    assert client.get("/api/v1/auth/me", headers=stronger).json()["is_superadmin"] is True
    assert client.get("/api/v1/auth/me", headers=moi).status_code == 401
    assert client.get("/api/v1/admin/overview", headers=moi).status_code == 401
    assert client.get("/api/v1/auth/me", headers=autre).json()["is_superadmin"] is False


def test_compte_non_verifie_provisionne_sans_acces(client, monkeypatch):
    headers = register(client, email="boss@quotra.com", verified=False, legal=False)
    profile = client.get("/api/v1/auth/me", headers=headers).json()
    monkeypatch.setattr(settings, "superadmin_user_ids", str(profile["id"]))
    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 404


def test_platform_journal(client, monkeypatch):
    from datetime import UTC, datetime

    year = datetime.now(UTC).year
    report = f"/api/v1/admin/report?year={year}"
    entries = "/api/v1/admin/entries"
    data = {
        "date": f"{year}-12-31", "kind": "expense", "category": "Infrastructure",
        "label": " Serveur ", "amountCents": 1201, "vatCents": 200,
    }
    user = register(client, email="owner@example.com")
    assert client.get(report, headers=user).status_code == 404
    assert client.post(entries, headers=user, json=data).status_code == 404
    admin = _admin_login(client, monkeypatch, register(client, email="boss@example.com"))
    for bad in [{"amountCents": 0}, {"vatCents": 1202}, {"label": " "}, {"amountCents": 1.2}]:
        assert client.post(entries, headers=admin, json=data | bad).status_code == 422
    result = client.post(entries, headers=admin, json=data)
    assert result.status_code == 201, result.text
    key = result.json()["id"]
    result = client.get(report, headers=admin).json()
    assert len(result["months"]) == 12
    assert sum(m["signups"] for m in result["months"]) == 2
    assert result["entries"] == [data | {"id": key, "reference": "", "label": "Serveur", "cancelled": False, "companyId": None, "source": "manual", "receipt": None}]
    assert not client.get(f"/api/v1/admin/report?year={year+1}", headers=admin).json()["entries"]
    cancel = f"{entries}/{key}/cancel"
    assert client.post(cancel, headers=user).status_code == 404
    assert client.post(cancel, headers=admin).status_code == 204
    assert client.get(report, headers=admin).json()["entries"][0]["cancelled"]
