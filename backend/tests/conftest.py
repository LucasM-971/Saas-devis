"""Fixtures partagées : client API branché sur la base MySQL de test."""

import os
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from scripts.disposable import require_disposable
from sqlalchemy.orm import close_all_sessions, sessionmaker

# Les sessions ouvertes en dehors des dépendances FastAPI doivent aussi être isolées.
TEST_URL = os.environ.get("TEST_DATABASE_URL", "mysql+pymysql://quottratest@127.0.0.1/quottratest")
os.environ.update(DATABASE_URL=TEST_URL, SENTRY_DSN="", EMAIL_MODE="console")

import app.models  # noqa: F401  (enregistre les modèles dans Base.metadata)
from app.config import settings
from app.core.rate_limit import reset_all_limiters
from app.core.security import create_email_verification_token
from app.database import Base, get_db
from app.main import app
from app.services.chat_sessions import session_proof


def chat_proof(public_id: str, uid: str) -> str:
    return session_proof(public_id, uid, int(time.time()) + 600)

# Rate limit désactivé par défaut dans les tests
@pytest.fixture(autouse=True)
def _sans_rate_limit(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", False)
    reset_all_limiters()
    yield
    reset_all_limiters()


# Les tests LLM simulent le client Anthropic : on ignore le LLM_PROVIDER du .env local.
@pytest.fixture(autouse=True)
def _provider_anthropic(monkeypatch):
    monkeypatch.setattr(settings, "llm_provider", "anthropic")


# Stripe désactivé par défaut : on ignore les clés du .env local.
# Les tests qui en ont besoin l'activent eux-mêmes (fixture stripe_on).
@pytest.fixture(autouse=True)
def _sans_stripe(monkeypatch):
    monkeypatch.setattr(settings, "stripe_secret_key", "")
    monkeypatch.setattr(settings, "stripe_webhook_secret", "")


# Aucun envoi réel : le .env local peut configurer un SMTP.
@pytest.fixture(autouse=True)
def _emails_console(monkeypatch):
    monkeypatch.setattr(settings, "email_mode", "console")


# Clé d'au moins 32 octets : PyJWT avertit en dessous pour HS256, et le .env local
# peut contenir une clé de dev plus courte.
@pytest.fixture(autouse=True)
def _cle_secrete_de_test(monkeypatch):
    monkeypatch.setattr(settings, "secret_key", "cle-de-test-uniquement-assez-longue-pour-hs256")


# Délai d'attente de verrou court : un test qui laisse une transaction ouverte
# fait échouer le nettoyage au lieu de bloquer toute la suite.
def make_test_engine():
    engine = create_engine(
        TEST_URL, connect_args={"init_command": "SET SESSION lock_wait_timeout = 15"}
    )


    @event.listens_for(engine, "engine_connect")
    def check(connection):
        require_disposable(connection, "test")
        connection.rollback()

    return engine


# Les sessions ouvertes par un test (même en échec) tiennent des verrous de
# métadonnées : on les ferme toutes avant de supprimer les tables.
def drop_test_tables(engine) -> None:
    close_all_sessions()
    engine.dispose()
    Base.metadata.drop_all(engine)
    engine.dispose()


@pytest.fixture
def db_sessionmaker(monkeypatch):
    engine = make_test_engine()
    engine.connect().close()

    Base.metadata.create_all(engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    monkeypatch.setattr("app.database.LimitSession", TestingSession)
    yield TestingSession
    drop_test_tables(engine)


@pytest.fixture
def client(db_sessionmaker):
    def override_get_db():
        db = db_sessionmaker()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    yield TestClient(app)
    app.dependency_overrides.clear()


# Crée un compte + entreprise et renvoie les en-têtes authentifiés. L'adresse est
# confirmée par le vrai lien de vérification, sauf si `verified=False`.
def register(
    client: TestClient,
    email="alice@acme.fr",
    company_name="Acme",
    legal: bool = True,
    verified: bool = True,
) -> dict[str, str]:
    r = client.post(
        "/api/v1/auth/register",
        json={"accept_terms": True, "email": email, "password": "motdepasse1234!", "company_name": company_name},
    )
    assert r.status_code == 201, r.text
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    if verified:
        user_id = client.get("/api/v1/auth/me", headers=headers).json()["id"]
        token = create_email_verification_token(user_id, email)
        r = client.post("/api/v1/auth/verify-email", json={"token": token})
        assert r.status_code == 204, r.text
    if not legal:
        return headers
    # Mentions obligatoires renseignées : sinon l'envoi de devis est refusé.
    r = client.patch("/api/v1/companies/current", json=LEGAL_MENTIONS, headers=headers)
    assert r.status_code == 200, r.text
    return headers


LEGAL_MENTIONS = {
    "address": "1 rue de la Paix, 75002 Paris",
    "siret": "12345678900011",
    "insuranceName": "Assur BTP",
    "insuranceContract": "D-0001",
    "insuranceCoverage": "France métropolitaine",
    "mediatorName": "Médiateur du bâtiment",
}
