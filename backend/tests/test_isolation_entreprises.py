"""Cloisonnement entre entreprises (RGPD art. 32) et durcissements de gravité moyenne."""

import pytest
from sqlalchemy import select

from app.models import AuditLog, Company, Conversation, Lead
from tests.conftest import register

QUOTE = {
    "clientName": "Alice",
    "clientEmail": "alice@example.fr",
    "clientAddress": "3 rue des Lilas",
    "vatRate": 0.2,
    "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 10, "unit": "m2"}],
}


def _two_companies(client):
    a = register(client, email="a@acme.fr", company_name="Acme")
    b = register(client, email="b@bobco.fr", company_name="Bob & Co")
    return a, b


def test_devis_d_une_autre_entreprise_inaccessible(client):
    a, b = _two_companies(client)
    qid = client.post("/api/v1/quotes", json=QUOTE, headers=a).json()["id"]

    assert all(q["id"] != qid for q in client.get("/api/v1/quotes", headers=b).json())
    assert client.patch(f"/api/v1/quotes/{qid}", json=QUOTE, headers=b).status_code == 404
    assert client.patch(
        f"/api/v1/quotes/{qid}/status", json={"status": "pret"}, headers=b
    ).status_code == 404
    assert client.post(f"/api/v1/quotes/{qid}/send", headers=b).status_code == 404
    assert client.delete(f"/api/v1/quotes/{qid}", headers=b).status_code == 404
    # Toujours là pour A.
    assert any(q["id"] == qid for q in client.get("/api/v1/quotes", headers=a).json())


def test_prospects_et_conversations_cloisonnes(client, db_sessionmaker):
    a, b = _two_companies(client)
    db = db_sessionmaker()
    acme = db.scalar(select(Company).where(Company.name == "Acme"))
    conv = Conversation(company_id=acme.id, session_uid="9" * 36, transcript=[])
    db.add(conv)
    db.flush()
    lead = Lead(company_id=acme.id, conversation_id=conv.id, first_name="Zoé", email="z@x.fr")
    db.add(lead)
    db.commit()
    lead_id, conv_id = lead.id, conv.id
    db.close()

    assert client.get("/api/v1/leads", headers=b).json() == []
    assert client.post(f"/api/v1/leads/{lead_id}/convert", headers=b).status_code == 404
    assert client.delete(f"/api/v1/leads/{lead_id}", headers=b).status_code == 404
    assert client.get(f"/api/v1/conversations/{conv_id}", headers=b).status_code == 404
    export = client.get("/api/v1/companies/current/export", headers=b).json()
    assert export["leads"] == [] and export["conversations"] == []


def test_reinitialisation_mot_de_passe_revoque_les_sessions(client, db_sessionmaker):
    headers = register(client)
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
    db = db_sessionmaker()
    from app.models import User

    user = db.scalar(select(User))
    user.token_version += 1  # même effet qu'un reset de mot de passe
    db.commit()
    db.close()
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_deconnexion_partout(client):
    headers = register(client)
    assert client.post("/api/v1/auth/logout-all", headers=headers).status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    r = client.post("/api/v1/auth/login", json={"email": "alice@acme.fr", "password": "motdepasse1234!"})
    fresh = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/api/v1/auth/me", headers=fresh).status_code == 200


def test_suppression_compte_anonymise_le_journal(client, db_sessionmaker):
    owner = register(client)
    # Bob rejoint Acme comme second propriétaire pour pouvoir supprimer son compte.
    bob = register(client, email="bob@acme.fr", company_name="Bob & Co")
    db = db_sessionmaker()
    from app.models import Membership, User

    acme = db.scalar(select(Company).where(Company.name == "Acme"))
    bob_user = db.scalar(select(User).where(User.email == "bob@acme.fr"))
    db.add(Membership(user_id=bob_user.id, company_id=acme.id, role="owner"))
    db.add(AuditLog(company_id=acme.id, actor_user_id=bob_user.id, action="x",
                    meta={"actor": "Bob Martin", "action": "a fait x"}))
    bobco = db.scalar(select(Company).where(Company.name == "Bob & Co"))
    db.delete(bobco)
    db.commit()
    db.close()

    r = client.request("DELETE", "/api/v1/auth/me", json={"password": "motdepasse1234!"}, headers=bob)
    assert r.status_code == 204, r.text
    db = db_sessionmaker()
    log = db.scalar(select(AuditLog).where(AuditLog.action == "x"))
    assert log.meta["actor"] == "Compte supprimé"
    db.close()
    assert client.get("/api/v1/auth/me", headers=owner).status_code == 200


def test_cors_restreint_hors_chat_public(client):
    origin = {"Origin": "https://site-pirate.example", "Access-Control-Request-Method": "GET"}
    r = client.options("/api/v1/quotes", headers=origin)
    assert r.headers.get("access-control-allow-origin") != "*"
    r = client.options("/api/v1/chat/config/abc", headers=origin)
    assert r.headers.get("access-control-allow-origin") == "*"


def test_en_tetes_de_securite(client):
    r = client.get("/health")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert "max-age" in r.headers["strict-transport-security"]


def test_prod_refuse_le_mode_email_console():
    from app.config import Settings

    values = dict(environment="prod", secret_key="x" * 40, email_mode="smtp",
                  frontend_url="https://app.test", smtp_host="smtp.test", smtp_user="api",
                  smtp_password="fiction", database_url="mysql+pymysql://api:fiction@db/service")
    Settings(**values)
    for invalid in (dict(email_mode="console"), dict(stripe_simulation_enabled=True),
                    dict(frontend_url="http://app.test"), dict(smtp_password=""),
                    dict(secret_key="CHANGER-MOI" * 5)):
        with pytest.raises(ValueError):
            Settings(**(values | invalid))


def test_sentry_nettoie_les_donnees_personnelles():
    from app.core.http_security import scrub_event

    event = {
        "request": {"url": "https://api.example/d/private-token", "query_string": "token=private-token", "data": {"email": "a@b.fr"}, "headers": {"Authorization": "Bearer x"}},
        "breadcrumbs": {"values": [{"message": "private-token"}]},
        "user": {"email": "a@b.fr"},
        "exception": {"values": [{"stacktrace": {"frames": [{"vars": {"phone": "06", "n": 1}}]}}]},
    }
    out = scrub_event(event, None)
    assert "request" not in out and "user" not in out and "breadcrumbs" not in out
    assert "vars" not in out["exception"]["values"][0]["stacktrace"]["frames"][0]


def test_chat_un_seul_moyen_de_contact_suffit():
    from app.api.v1.chat import _missing_contact_fields
    from app.llm.schemas import ExtractionResult

    base = {"postal_code": "75011", "customer": {"first_name": "A", "last_name": "B"}}
    with_email = ExtractionResult.model_validate(
        {**base, "customer": {**base["customer"], "email": "a@b.fr"}}
    )
    with_phone = ExtractionResult.model_validate(
        {**base, "customer": {**base["customer"], "phone": "0600000000"}}
    )
    none = ExtractionResult.model_validate(base)
    assert _missing_contact_fields(with_email) == []
    assert _missing_contact_fields(with_phone) == []
    assert _missing_contact_fields(none) == ["votre adresse email ou votre numéro de téléphone"]
