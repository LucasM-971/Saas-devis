"""Console d'administration : accès réservé aux SUPERADMIN_EMAILS, alertes."""

from datetime import timedelta

import pytest

from app.api.v1.admin import parse_location
from app.config import settings
from app.models import Company
from tests.conftest import register


@pytest.fixture
def superadmin(monkeypatch):
    monkeypatch.setattr(settings, "superadmin_emails", "boss@quotra.com, autre@x.fr")


def test_parse_location():
    assert parse_location("1 rue de la Paix, 75002 Paris") == ("75", "Paris")
    assert parse_location("Route 97400 Saint-Denis") == ("974", "Saint-Denis")
    assert parse_location("sans code") == (None, None)
    assert parse_location(None) == (None, None)


def test_overview_cache_aux_autres_comptes(client, superadmin):
    headers = register(client, email="alice@acme.fr")
    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 404
    assert client.get("/api/v1/admin/overview").status_code == 401


def test_overview_desactive_sans_config(client, monkeypatch):
    monkeypatch.setattr(settings, "superadmin_emails", "")
    headers = register(client, email="boss@quotra.com", company_name="Moi")
    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 404


def test_overview_donnees_et_alertes(client, superadmin, db_sessionmaker):
    admin = register(client, email="BOSS@quotra.com", company_name="Moi")
    register(client, email="alice@acme.fr", company_name="Acme")
    register(client, email="bob@bati.fr", company_name="Bati")

    with db_sessionmaker() as db:
        acme = db.query(Company).filter_by(name="Acme").one()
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


def test_me_indique_superadmin(client, superadmin):
    moi = register(client, email="boss@quotra.com", company_name="Moi")
    autre = register(client, email="alice@acme.fr")
    assert client.get("/api/v1/auth/me", headers=moi).json()["is_superadmin"] is True
    assert client.get("/api/v1/auth/me", headers=autre).json()["is_superadmin"] is False
