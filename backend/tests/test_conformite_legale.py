"""Conformité : preuve d'acceptation des CGU, mentions obligatoires, rétractation."""

from sqlalchemy import select

import app.api.v1.quotes as quotes_api
from app.core.legal import TERMS_VERSION
from app.models import User
from app.services.quote_pdf import render_quote_html
from tests.conftest import register


def test_inscription_refusee_sans_acceptation_des_cgu(client):
    r = client.post(
        "/api/v1/auth/register",
        json={"email": "x@acme.fr", "password": "motdepasse1234!", "company_name": "Acme"},
    )
    assert r.status_code == 422
    assert r.json()["code"] == 10009


def test_inscription_trace_version_et_date(client, db_sessionmaker):
    register(client, email="cgu@acme.fr")
    db = db_sessionmaker()
    user = db.scalar(select(User).where(User.email == "cgu@acme.fr"))
    assert user.terms_version == TERMS_VERSION
    assert user.terms_accepted_at is not None
    db.close()


def test_envoi_refuse_sans_assurance_decennale(client, db_sessionmaker, monkeypatch):
    from app.models import Company
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda q, c, template=None: b"%PDF")
    headers = register(client)
    db = db_sessionmaker()
    for company in db.scalars(select(Company)):
        company.insurance_name = None
    db.commit()
    db.close()
    body = {"clientName": "Alice", "clientEmail": "alice@example.fr", "vatRate": 0.2,
            "clientAddress": "3 rue des Lilas, 69001 Lyon",
            "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 10, "unit": "m2"}]}
    qid = client.post("/api/v1/quotes", json=body, headers=headers).json()["id"]
    client.patch(f"/api/v1/quotes/{qid}/status", json={"status": "pret"}, headers=headers)
    r = client.post(f"/api/v1/quotes/{qid}/send", headers=headers)
    assert r.status_code == 422
    assert r.json()["code"] == 30008


def test_pdf_contient_retractation_et_formulaire(client, db_sessionmaker):
    from app.models import Company, Quote
    headers = register(client)
    body = {"clientName": "Alice", "clientEmail": "alice@example.fr", "vatRate": 0.2,
            "clientAddress": "3 rue des Lilas, 69001 Lyon",
            "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 10, "unit": "m2"}]}
    qid = client.post("/api/v1/quotes", json=body, headers=headers).json()["id"]
    db = db_sessionmaker()
    quote = db.get(Quote, int(qid))
    html = render_quote_html(quote, db.get(Company, quote.company_id))
    assert "14 jours" in html
    assert "Formulaire de rétractation" in html
    assert "bon pour accord" in html
    db.close()


def _quote(client, headers, **extra):
    body = {"clientName": "Alice", "clientEmail": "alice@example.fr", "vatRate": 0.2,
            "clientAddress": "3 rue des Lilas, 69001 Lyon",
            "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 10, "unit": "m2"}], **extra}
    r = client.post("/api/v1/quotes", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def test_envoi_refuse_sans_adresse_client(client, monkeypatch):
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda q, c, template=None: b"%PDF")
    headers = register(client)
    qid = _quote(client, headers, clientAddress=None)["id"]
    client.patch(f"/api/v1/quotes/{qid}/status", json={"status": "pret"}, headers=headers)
    r = client.post(f"/api/v1/quotes/{qid}/send", headers=headers)
    assert r.json()["code"] == 30008


def test_pdf_affiche_validite_conditions_et_tva_reduite(client, db_sessionmaker):
    from app.models import Company, Quote
    headers = register(client)
    q = _quote(client, headers, vatRate=0.1, validUntil="2027-01-31", siteAddress="Chantier 12 rue X",
               executionDelay="Début sous 3 semaines, durée 5 jours", paymentTerms="30 % à la commande")
    assert q["validUntil"] == "2027-01-31" and q["siteAddress"] == "Chantier 12 rue X"
    db = db_sessionmaker()
    quote = db.get(Quote, int(q["id"]))
    html = render_quote_html(quote, db.get(Company, quote.company_id))
    for needle in ("31/01/2027", "Chantier 12 rue X", "Début sous 3 semaines", "30 % à la commande",
                   "279-0 bis", "3 rue des Lilas"):
        assert needle in html, needle
    db.close()


def test_mot_de_passe_trop_court_refuse(client):
    r = client.post("/api/v1/auth/register", json={
        "accept_terms": True, "email": "c@acme.fr", "password": "court1!", "company_name": "A"})
    assert r.status_code == 422


def test_mot_de_passe_sans_caractere_special_refuse(client):
    r = client.post("/api/v1/auth/register", json={
        "accept_terms": True, "email": "c@acme.fr", "password": "motdepasse12", "company_name": "A"})
    assert r.status_code == 422


def test_compte_bloque_apres_5_echecs(client):
    register(client, email="lock@acme.fr")
    for _ in range(5):
        r = client.post("/api/v1/auth/login", json={"email": "lock@acme.fr", "password": "mauvais"})
        assert r.status_code == 401
    r = client.post("/api/v1/auth/login", json={"email": "lock@acme.fr", "password": "mauvais"})
    assert r.status_code == 429
    recovered = client.post("/api/v1/auth/login", json={"email": "lock@acme.fr", "password": "motdepasse1234!"})
    assert recovered.status_code == 200 and recovered.json()["two_factor_required"]
    assert r.json()["code"] == 10010


def test_suppression_prospect_efface_conversation_et_brouillon(client, db_sessionmaker):
    from app.models import Company, Conversation, Lead, Quote
    headers = register(client)
    db = db_sessionmaker()
    company = db.scalars(select(Company)).first()
    conv = Conversation(company_id=company.id, session_uid="0" * 36, transcript=[{"role": "user"}])
    db.add(conv)
    db.flush()
    lead = Lead(company_id=company.id, conversation_id=conv.id, first_name="Bob", email="b@x.fr")
    db.add(lead)
    db.commit()
    lead_id, conv_id = lead.id, conv.id
    db.close()
    client.post(f"/api/v1/leads/{lead_id}/convert", headers=headers)

    r = client.delete(f"/api/v1/leads/{lead_id}", headers=headers)
    assert r.status_code == 204
    db = db_sessionmaker()
    assert db.get(Lead, lead_id) is None
    assert db.get(Conversation, conv_id) is None
    assert db.scalars(select(Quote)).first() is None
    db.close()


def test_export_puis_suppression_entreprise(client, db_sessionmaker):
    from app.models import Company
    headers = register(client)
    _quote(client, headers)
    export = client.get("/api/v1/companies/current/export", headers=headers).json()
    assert export["company"]["name"] == "Acme"
    assert export["members"][0]["email"] == "alice@acme.fr"
    assert len(export["quotes"]) == 1 and "sent_pdf" not in export["quotes"][0]

    r = client.request("DELETE", "/api/v1/companies/current", json={"confirm": "Mauvais"}, headers=headers)
    assert r.status_code == 422
    r = client.request("DELETE", "/api/v1/companies/current", json={"confirm": "Acme"}, headers=headers)
    assert r.status_code == 204
    db = db_sessionmaker()
    assert db.scalars(select(Company)).first() is None
    db.close()


def test_suppression_compte_seul_proprietaire_refusee_puis_ok(client):
    headers = register(client)
    r = client.request("DELETE", "/api/v1/auth/me", json={"password": "motdepasse1234!"}, headers=headers)
    assert r.status_code == 409
    client.request("DELETE", "/api/v1/companies/current", json={"confirm": "Acme"}, headers=headers)
    r = client.request("DELETE", "/api/v1/auth/me", json={"password": "motdepasse1234!"}, headers=headers)
    assert r.status_code == 204


def test_purge_supprime_les_donnees_echues(db_sessionmaker):
    from datetime import datetime, timedelta

    from app.models import AuditLog, Company, Conversation, Lead
    from app.services.retention import purge
    db = db_sessionmaker()
    company = Company(public_id="1" * 36, name="P", slug="p")
    db.add(company)
    db.flush()
    old = datetime(2020, 1, 1)
    db.add_all([
        Lead(company_id=company.id, first_name="Vieux", created_at=old),
        Lead(company_id=company.id, first_name="Recent"),
        Conversation(company_id=company.id, session_uid="2" * 36, last_activity_at=old),
        AuditLog(company_id=company.id, action="x", created_at=old),
    ])
    db.commit()
    report = purge(db, now=datetime.now() + timedelta(days=1))
    assert report.counts["leads"] == 1
    assert report.counts["conversations_abandonnees"] == 1
    assert report.counts["audit_logs"] == 1
    assert [x.first_name for x in db.scalars(select(Lead))] == ["Recent"]
    db.close()


def test_devis_tva_mixte_api_et_pdf(client, db_sessionmaker):
    from app.models import Company, Quote
    headers = register(client)
    body = {"clientName": "Alice", "vatRate": 0.2, "clientAddress": "3 rue des Lilas",
            "lines": [{"label": "Fourniture", "quantity": 1, "unitPrice": 1000, "unit": "flat"},
                      {"label": "Pose", "quantity": 1, "unitPrice": 500, "unit": "flat", "vatRate": 0.1}]}
    q = client.post("/api/v1/quotes", json=body, headers=headers).json()
    assert [line["vatRate"] for line in q["lines"]] == [None, 0.1]
    db = db_sessionmaker()
    quote = db.get(Quote, int(q["id"]))
    assert quote.total == 1750  # 1500 HT + 200 + 50
    html = render_quote_html(quote, db.get(Company, quote.company_id))
    assert "TVA 20 % sur" in html and "TVA 10 % sur" in html
    assert "279-0 bis" in html
    db.close()


def test_purge_detache_les_devis_et_supprime_les_photos_expirees(db_sessionmaker):
    from datetime import datetime, timedelta

    from app.models import Company, Conversation, Quote
    from app.models.conversation_photo import ConversationPhoto
    from app.services.retention import purge

    now = datetime(2026, 12, 21)
    with db_sessionmaker() as db:
        company = Company(public_id="p" * 36, name="Pilote", slug="pilote")
        db.add(company)
        db.flush()
        for ref, days, status in (
            ("accepte", 1460, "accepted"),
            ("refuse", 1460, "rejected"),
            ("expire", 4015, "accepted"),
            ("recent", 60, "accepted"),
            ("abandon", 31, None),
        ):
            date = now - timedelta(days=days)
            chat = Conversation(company_id=company.id, session_uid=ref, created_at=date,
                                last_activity_at=date, transcript=[{"content": "test"}])
            db.add(chat)
            db.flush()
            db.add(ConversationPhoto(company_id=company.id, conversation_id=chat.id,
                                     content_type="image/png", size=1, data=b"x"))
            if status:
                db.add(Quote(company_id=company.id, conversation_id=chat.id, reference=ref,
                             status=status, created_at=date, updated_at=date, total=100))
        db.commit()
        purge(db, now=now)
        db.expire_all()
        remaining = db.scalars(select(Conversation)).one()
        assert remaining.session_uid == "recent"
        assert db.scalars(select(ConversationPhoto.conversation_id)).one() == remaining.id
        quotes = {q.reference: (q.conversation_id, q.total) for q in db.scalars(select(Quote))}
        assert quotes == {"accepte": (None, 100), "recent": (remaining.id, 100)}
        assert not any(purge(db, now=now).counts.values())
