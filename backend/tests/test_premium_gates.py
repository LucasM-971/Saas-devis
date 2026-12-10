"""Gates par offre : quota de devis, personnalisation du modèle, multi-entreprises."""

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


def test_plan_par_defaut_essentiel_avec_quota(client):
    headers = register(client)
    r = client.get("/api/v1/billing/plan", headers=headers)
    assert r.status_code == 200
    body = r.json()
    assert body["plan"] == "essentiel"
    assert body["features"]["quote_customization"] is False
    assert body["quoteQuota"] == {"used": 0, "limit": 40}


def test_passage_pro_debloque_la_personnalisation(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["plan"] == "pro"
    assert body["features"]["quote_customization"] is True
    assert body["features"]["multi_company"] is False
    assert body["quoteQuota"]["limit"] == 200


def test_passage_entreprise_debloque_tout(client):
    headers = register(client)
    _set_plan(client, headers, "entreprise")
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert all(body["features"].values())
    assert body["quoteQuota"]["limit"] is None


def test_plan_inconnu_rejete(client):
    headers = register(client)
    r = client.post("/api/v1/billing/plan", json={"plan": "platine"}, headers=headers)
    assert r.status_code == 422


# ─── Quota mensuel de devis ───────────────────────────────────────────────────


def test_quota_essentiel_bloque_le_41e_devis(client):
    headers = register(client)
    for _ in range(40):
        assert client.post("/api/v1/quotes", json=QUOTE_BODY, headers=headers).status_code == 201
    r = client.post("/api/v1/quotes", json=QUOTE_BODY, headers=headers)
    assert r.status_code == 403
    assert r.json()["code"] == 12001
    # Le quota est bien reflété par l'API billing.
    quota = client.get("/api/v1/billing/plan", headers=headers).json()["quoteQuota"]
    assert quota == {"used": 40, "limit": 40}


def test_quota_entreprise_illimite(client):
    headers = register(client)
    _set_plan(client, headers, "entreprise")
    for _ in range(41):
        assert client.post("/api/v1/quotes", json=QUOTE_BODY, headers=headers).status_code == 201


# ─── Personnalisation du modèle de devis ──────────────────────────────────────


def test_template_bloque_en_essentiel(client):
    headers = register(client)
    r = client.patch("/api/v1/quote-templates", json={"accentColor": "#ff0000"}, headers=headers)
    assert r.status_code == 403
    assert r.json()["code"] == 12002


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


def test_deuxieme_entreprise_bloquee_en_pro(client):
    headers = register(client)
    _set_plan(client, headers, "pro")
    r = client.post("/api/v1/companies", json={"name": "Deuxième"}, headers=headers)
    assert r.status_code == 403
    assert r.json()["code"] == 12003


def test_deuxieme_entreprise_autorisee_en_entreprise(client):
    headers = register(client)
    _set_plan(client, headers, "entreprise")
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
