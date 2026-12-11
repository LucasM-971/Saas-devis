"""Cohérence des offres : chaque plan a ses limites, ses prix et ses drapeaux ;
l'offre gratuite ne passe jamais par Stripe ; une seule tête de migration."""

from alembic.config import Config
from alembic.script import ScriptDirectory

import pytest

from app.config import settings
from app.models import Company
from app.models.company import PAID_PLANS, PLANS
from app.services import features, stripe_billing
from tests.conftest import register


@pytest.fixture
def stripe_on(monkeypatch):
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_x")
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_x")


# ─── Tables de features.py ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "table",
    [features._QUOTE_LIMITS, features._SEAT_LIMITS, features._ZONE_LIMITS,
     features.PLAN_PRICES, features._FEATURES],
    ids=["quotes", "seats", "zones", "prices", "features"],
)
def test_chaque_offre_est_definie_partout(table):
    assert set(table) == set(PLANS)


def test_memes_drapeaux_pour_toutes_les_offres():
    keys = {frozenset(flags) for flags in features._FEATURES.values()}
    assert len(keys) == 1


def test_offres_payantes_sous_ensemble_et_gratuit_a_zero():
    assert set(PAID_PLANS) < set(PLANS)
    assert set(PLANS) - set(PAID_PLANS) == {"gratuit"}
    assert features.PLAN_PRICES["gratuit"] == {"monthly": 0, "yearly": 0}
    for plan in PAID_PLANS:
        prices = features.PLAN_PRICES[plan]
        assert 0 < prices["yearly"] < prices["monthly"]


def test_offres_croissantes():
    """Une offre plus chère ne donne jamais moins que la précédente."""
    big = 10**9

    def lim(v):
        return big if v is None else v

    for low, high in zip(PLANS, PLANS[1:], strict=False):
        assert lim(features.monthly_quote_limit(low)) <= lim(features.monthly_quote_limit(high))
        assert features.seat_limit(low) <= features.seat_limit(high)
        assert lim(features.zone_limit(low)) <= lim(features.zone_limit(high))
        for flag, on in features.plan_features(low).items():
            if on:
                assert features.has_feature(high, flag), (low, high, flag)


def test_plan_inconnu_retombe_sur_gratuit():
    assert features.DEFAULT_PLAN == "gratuit"
    assert features.plan_features("inconnu") == features.plan_features("gratuit")
    assert features.monthly_quote_limit("inconnu") == features.monthly_quote_limit("gratuit")


# ─── Offre gratuite et Stripe ─────────────────────────────────────────────────


def test_checkout_refuse_l_offre_gratuite(client, stripe_on, monkeypatch):
    headers = register(client)
    monkeypatch.setattr(stripe_billing, "has_live_subscription", lambda c: False)
    monkeypatch.setattr(
        stripe_billing, "create_checkout_url",
        lambda *a, **kw: pytest.fail("Stripe ne doit pas être appelé"),
    )
    r = client.post("/api/v1/billing/checkout", json={"plan": "gratuit"}, headers=headers)
    assert r.status_code == 422


def test_gratuit_garde_l_acces_apres_l_essai(client, stripe_on, db_sessionmaker):
    headers = register(client)
    with db_sessionmaker() as db:
        company = db.query(Company).one()
        assert company.plan == "gratuit"
        company.trial_ends_at = None
        company.subscription_status = None
        db.commit()
    body = client.get("/api/v1/billing/plan", headers=headers).json()
    assert body["access"] is True
    r = client.post("/api/v1/quotes", json={
        "clientName": "Jean", "vatRate": 0.2,
        "lines": [{"label": "Pose", "quantity": 1, "unitPrice": 100, "unit": "m2"}],
    }, headers=headers)
    assert r.status_code == 201


def test_support_prioritaire_seulement_pro_et_entreprise(client):
    plans = {p["id"]: p for p in client.get("/api/v1/billing/plans").json()}
    for plan_id, has in {"gratuit": False, "essentiel": False, "pro": True, "entreprise": True}.items():
        assert any("Support prioritaire" in f for f in plans[plan_id]["features"]) is has


# ─── Migrations ───────────────────────────────────────────────────────────────


def test_une_seule_tete_de_migration():
    script = ScriptDirectory.from_config(Config("alembic.ini"))
    heads = script.get_heads()
    assert len(heads) == 1, f"plusieurs têtes Alembic : {heads}"
