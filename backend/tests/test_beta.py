"""Programme bêta (amovible) : code Pro 7 jours puis formulaire de retour."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.config import settings
from app.models import BetaAccess, Company
from tests.conftest import register


@pytest.fixture(autouse=True)
def _codes(monkeypatch):
    monkeypatch.setattr(settings, "beta_codes", "BETA2026, autre")


def _plan(client, headers) -> str:
    return client.get("/api/v1/billing/plan", headers=headers).json()["plan"]


def test_statut_initial(client):
    headers = register(client)
    body = client.get("/api/v1/beta/status", headers=headers).json()
    assert body == {"enabled": True, "decided": False, "active": False, "endsAt": None, "feedbackDue": False}


def test_code_invalide(client):
    headers = register(client)
    assert client.post("/api/v1/beta/redeem", json={"code": "faux"}, headers=headers).status_code == 422


def test_code_donne_pro_7_jours_une_seule_fois(client):
    headers = register(client)
    r = client.post("/api/v1/beta/redeem", json={"code": " beta2026 "}, headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["active"] is True
    assert _plan(client, headers) == "pro"
    assert client.post("/api/v1/beta/redeem", json={"code": "autre"}, headers=headers).status_code == 409


def test_passer_puis_plus_de_code(client):
    headers = register(client)
    assert client.post("/api/v1/beta/skip", headers=headers).json()["decided"] is True
    assert client.post("/api/v1/beta/redeem", json={"code": "BETA2026"}, headers=headers).status_code == 409


def test_fin_des_7_jours_retour_offre_et_formulaire(client, db_sessionmaker):
    headers = register(client)
    client.post("/api/v1/beta/redeem", json={"code": "BETA2026"}, headers=headers)
    assert client.post("/api/v1/beta/feedback", json={"rating": 4}, headers=headers).status_code == 409
    with db_sessionmaker() as db:
        row = db.scalar(select(BetaAccess))
        row.ends_at -= timedelta(days=8)
        db.get(Company, row.company_id).trial_ends_at = row.ends_at
        db.commit()
    body = client.get("/api/v1/beta/status", headers=headers).json()
    assert body["feedbackDue"] is True and body["active"] is False
    assert _plan(client, headers) == "gratuit"
    r = client.post("/api/v1/beta/feedback", json={"rating": 4, "bugs": "Un bug", "wishes": "Export"}, headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["feedbackDue"] is False
    assert client.post("/api/v1/beta/feedback", json={"rating": 5}, headers=headers).status_code == 409


def test_desactive_sans_codes(client, monkeypatch):
    monkeypatch.setattr(settings, "beta_codes", "")
    headers = register(client)
    assert client.get("/api/v1/beta/status", headers=headers).json()["enabled"] is False
