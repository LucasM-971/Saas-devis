"""Gates par offre : quota de devis, personnalisation du modèle, multi-entreprises."""

import pytest

from tests.conftest import register

QUOTE_BODY = {
    "clientName": "Client Test",
    "vatRate": 0.2,
    "lines": [{"label": "Peinture", "quantity": 10, "unitPrice": 28, "unit": "m2"}],
}


def _set_plan(client, headers, plan: str) -> None:
    r = client.post("/api/v1/billing/plan", json={"plan": plan}, headers=headers)
    assert r.status_code == 200, r.text


# ─── GET /billing/plan ────────────────────────────────────────────────────────


def test_plan_par_defaut_gratuit_avec_quota(client):
    headers = register(client)
    r = client.get("/api/v1/billing/plan", headers=headers)
    assert r.status_code == 200
    body = r.json()
    assert body["plan"] == "gratuit"
    assert body["features"]["quote_customization"] is False
    assert body["quoteQuota"] == {"used": 0, "limit": 30}


def test_passage_pro_debloque_la_personnalisation(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "pro"
    assert body["features"]["quote_customization"] is True
    assert all(body["features"].values())
    assert body["quoteQuota"]["limit"] is None


def test_offre_entreprise_retiree(client):
    headers = register(client)
    r = client.post("/api/v1/billing/plan", json={"plan": "entreprise"}, headers=headers)
    assert r.status_code == 422


def test_plan_inconnu_rejete(client):
    headers = register(client)
    r = client.post("/api/v1/billing/plan", json={"plan": "platine"}, headers=headers)
    assert r.status_code == 422


# ─── Quota mensuel de devis ───────────────────────────────────────────────────


def test_quota_gratuit_bloque_le_31e_devis(client):
    headers = register(client)
    for _ in range(30):
        assert client.post("/api/v1/quotes", json=QUOTE_BODY, headers=headers).status_code == 201
    r = client.post("/api/v1/quotes", json=QUOTE_BODY, headers=headers)
    assert r.status_code == 403
    assert r.json()["code"] == 12001
    # Le quota est bien reflété par l'API billing.
    quota = client.get("/api/v1/billing/plan", headers=headers).json()["quoteQuota"]
    assert quota == {"used": 30, "limit": 30}


def test_quota_pro_illimite(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    for _ in range(41):
        assert client.post("/api/v1/quotes", json=QUOTE_BODY, headers=headers).status_code == 201


# ─── Personnalisation du modèle de devis ──────────────────────────────────────


def test_template_bloque_en_gratuit(client):
    headers = register(client)
    r = client.patch("/api/v1/quote-templates", json={"accentColor": "#ff0000"}, headers=headers)
    assert r.status_code == 403
    assert r.json()["code"] == 12002


def test_template_autorise_en_essentiel(client):
    headers = register(client)
    _set_plan(client, headers, "essentiel")
    plan = client.get("/api/v1/billing/plan", headers=headers).json()
    assert plan["features"]["quote_customization"] is True
    r = client.patch("/api/v1/quote-templates", json={"accentColor": "#ff0000"}, headers=headers)
    assert r.status_code == 200
    assert r.json()["accentColor"] == "#ff0000"


def test_template_autorise_en_pro(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    r = client.patch("/api/v1/quote-templates", json={"accentColor": "#ff0000"}, headers=headers)
    assert r.status_code == 200
    assert r.json()["accentColor"] == "#ff0000"


def test_template_lecture_libre_en_essentiel(client):
    headers = register(client)
    assert client.get("/api/v1/quote-templates", headers=headers).status_code == 200


# ─── Multi-entreprises ────────────────────────────────────────────────────────


def test_deuxieme_entreprise_bloquee_en_essentiel(client):
    headers = register(client)
    _set_plan(client, headers, "essentiel")
    r = client.post("/api/v1/companies", json={"name": "Deuxième"}, headers=headers)
    assert r.status_code == 403
    assert r.json()["code"] == 12003


def test_deuxieme_entreprise_autorisee_en_pro(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    r = client.post("/api/v1/companies", json={"name": "Deuxième", "metier": "peinture"}, headers=headers)
    assert r.status_code == 201
    assert r.json()["name"] == "Deuxième"
    # La nouvelle entreprise apparaît dans /me.
    me = client.get("/api/v1/auth/me", headers=headers).json()
    assert len(me["memberships"]) == 2


def test_changement_de_plan_reserve_au_owner(client, db_sessionmaker):
    from sqlalchemy import select

    from app.models import Membership, User

    headers = register(client)
    bob_headers = register(client, email="bob@acme.fr", company_name="Bob & Co")

    # Bob devient simple membre de l'entreprise d'Alice.
    db = db_sessionmaker()
    try:
        alice_company = db.scalar(
            select(Membership.company_id)
            .join(User, Membership.user_id == User.id)
            .where(User.email == "alice@acme.fr")
        )
        bob = db.scalar(select(User).where(User.email == "bob@acme.fr"))
        db.add(Membership(user_id=bob.id, company_id=alice_company, role="member"))
        db.commit()
    finally:
        db.close()

    r = client.post(
        "/api/v1/billing/plan",
        json={"plan": "pro"},
        headers={**bob_headers, "X-Company-Id": str(alice_company)},
    )
    assert r.status_code == 403


# ─── Utilisateurs, zones, marque blanche ──────────────────────────────────────


@pytest.fixture
def no_email(monkeypatch):
    monkeypatch.setattr("app.api.v1.invitations.send_email", lambda **kw: None)


def _invite(client, headers, email):
    return client.post("/api/v1/invitations", json={"email": email, "role": "member"}, headers=headers)


def test_invitation_bloquee_en_gratuit(client, no_email):
    headers = register(client)
    r = _invite(client, headers, "bob@acme.fr")
    assert r.status_code == 403
    assert r.json()["code"] == 12008


def test_essentiel_limite_a_cinq_utilisateurs(client, no_email):
    headers = register(client)
    _set_plan(client, headers, "essentiel")
    for i in range(4):  # le propriétaire occupe la 1re place
        assert _invite(client, headers, f"u{i}@acme.fr").status_code == 201
    r = _invite(client, headers, "trop@acme.fr")
    assert r.status_code == 403 and r.json()["code"] == 12008


def test_pro_limite_a_dix_utilisateurs(client, no_email):
    headers = register(client)
    _set_plan(client, headers, "pro")
    for i in range(9):  # le propriétaire occupe la 1re place
        assert _invite(client, headers, f"u{i}@acme.fr").status_code == 201
    r = _invite(client, headers, "trop@acme.fr")
    assert r.status_code == 403 and r.json()["code"] == 12008


def _zones(n):
    return [{"postalCode": f"750{i:02d}"} for i in range(1, n + 1)]


def test_gratuit_limite_a_une_zone(client):
    headers = register(client)
    assert client.put("/api/v1/zones", json=_zones(1), headers=headers).status_code == 200
    r = client.put("/api/v1/zones", json=_zones(2), headers=headers)
    assert r.status_code == 403 and r.json()["code"] == 12009


def test_essentiel_limite_a_trois_zones(client):
    headers = register(client)
    _set_plan(client, headers, "essentiel")
    assert client.put("/api/v1/zones", json=_zones(3), headers=headers).status_code == 200
    r = client.put("/api/v1/zones", json=_zones(4), headers=headers)
    assert r.status_code == 403 and r.json()["code"] == 12009


def test_zones_illimitees_en_pro(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    assert client.put("/api/v1/zones", json=_zones(10), headers=headers).status_code == 200


def test_mention_quottra_retiree_en_pro(client):
    headers = register(client)
    public_id = client.get("/api/v1/auth/me", headers=headers).json()["memberships"][0]["company"]["publicId"]
    assert client.get(f"/api/v1/chat/config/{public_id}").json()["show_branding"] is True
    _set_plan(client, headers, "pro")
    assert client.get(f"/api/v1/chat/config/{public_id}").json()["show_branding"] is False
