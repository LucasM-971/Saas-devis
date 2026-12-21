import uuid
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

import app.models  # noqa: F401
from app.api.v1 import chat as chat_api
from app.database import get_db
from app.llm import extractor
from app.llm.schemas import ExtractedCustomer, ExtractedLineItem, ExtractionResult
from app.main import app
from app.models import Company, Lead, PriceItem, Quote, Service, ServiceZone
from tests.conftest import prepare_test_tables, reset_test_tables, make_test_engine


@pytest.fixture
def env():
    try:
        engine = make_test_engine()
        engine.connect().close()
    except Exception:
        pytest.skip("MySQL de test indisponible")

    prepare_test_tables(engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    yield TestingSession, TestClient(app)
    app.dependency_overrides.clear()
    reset_test_tables(engine)


def _seed(TestingSession):
    session = TestingSession()
    company = Company(
        public_id=str(uuid.uuid4()),
        name="Atelier Dupont",
        slug=f"atelier-{uuid.uuid4().hex[:8]}",
        is_active=True,
    )
    session.add(company)
    session.flush()
    service = Service(company_id=company.id, name="Peinture", slug="peinture", is_active=True)
    session.add(service)
    session.flush()
    session.add(
        ServiceZone(company_id=company.id, label="Paris 16e", postal_code="75016", is_active=True)
    )
    item = PriceItem(
        company_id=company.id,
        service_id=service.id,
        label="Peinture murs",
        unit="m2",
        unit_price=Decimal("45"),
        is_active=True,
    )
    session.add(item)
    session.commit()
    public_id, item_id, company_id = company.public_id, item.id, company.id
    session.close()
    return public_id, item_id, company_id


def test_conversation_donne_un_devis(env, monkeypatch):
    TestingSession, client = env
    public_id, item_id, company_id = _seed(TestingSession)

    def fake_extract(**kwargs):
        return ExtractionResult(
            service_slug="peinture",
            postal_code="75016",
            customer=ExtractedCustomer(first_name="Alice", last_name="Martin", email="alice@example.fr"),
            items=[ExtractedLineItem(price_item_id=str(item_id), quantity=24)],
        )

    monkeypatch.setattr(extractor, "extract", fake_extract)

    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": public_id, "message": "Repeindre 24 m² à Paris 16e"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["outcome"] == "quote"
    # 45 * 24 = 1080 HT, +20 % = 1296 TTC.
    assert body["quote"]["subtotal"] == 1080.0
    assert body["quote"]["total"] == 1296.0
    assert len(body["quote"]["lines"]) == 1

    # Le devis est persisté avec sa ligne rattachée au poste de la grille.
    check = TestingSession()
    quote = check.scalar(select(Quote).where(Quote.company_id == company_id))
    assert quote is not None
    assert quote.customer_email == "alice@example.fr"
    assert quote.lines[0].price_item_id == item_id
    check.close()


def test_hors_zone_donne_un_lead(env, monkeypatch):
    TestingSession, client = env
    public_id, item_id, company_id = _seed(TestingSession)

    def fake_extract(**kwargs):
        return ExtractionResult(
            service_slug="peinture",
            postal_code="13001",  # hors zone desservie
            customer=ExtractedCustomer(first_name="Bob", last_name="Durand", phone="0600000000"),
            items=[ExtractedLineItem(price_item_id=str(item_id), quantity=10)],
        )

    monkeypatch.setattr(extractor, "extract", fake_extract)

    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": public_id, "message": "Repeindre à Marseille"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["outcome"] == "lead"
    assert body["lead_reason"] == "out_of_zone"

    check = TestingSession()
    lead = check.scalar(select(Lead).where(Lead.company_id == company_id))
    assert lead is not None and lead.reason == "out_of_zone"
    assert check.scalar(select(Quote).where(Quote.company_id == company_id)) is None
    check.close()


def test_entreprise_inconnue_renvoie_404(env):
    _TestingSession, client = env
    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": str(uuid.uuid4()), "message": "Bonjour"},
    )
    assert resp.status_code == 404


# Sature le quota de l'offre Essentiel (50 devis ce mois-ci).
def _saturer_quota(TestingSession, company_id):
    session = TestingSession()
    for i in range(50):
        session.add(Quote(
            company_id=company_id,
            reference=f"DEV-QUOTA-{i:04d}",
            status="draft",
            subtotal=Decimal("100.00"),
            tax_rate=Decimal("20"),
            total=Decimal("120.00"),
        ))
    session.commit()
    session.close()


def test_quota_atteint_donne_un_lead(env, monkeypatch):
    TestingSession, client = env
    public_id, item_id, company_id = _seed(TestingSession)
    _saturer_quota(TestingSession, company_id)

    def fake_extract(**kwargs):
        return ExtractionResult(
            service_slug="peinture",
            postal_code="75016",
            customer=ExtractedCustomer(first_name="Chloé", last_name="Petit", email="chloe@example.fr"),
            items=[ExtractedLineItem(price_item_id=str(item_id), quantity=12)],
        )

    monkeypatch.setattr(extractor, "extract", fake_extract)

    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": public_id, "message": "Repeindre 12 m² à Paris 16e"},
    )
    assert resp.status_code == 200
    body = resp.json()
    # La demande chiffrable devient un lead, sans exposer la raison au prospect.
    assert body["outcome"] == "lead"
    assert body["lead_reason"] == "quota_exceeded"
    assert "quota" not in body["message"].lower()

    check = TestingSession()
    lead = check.scalar(select(Lead).where(Lead.company_id == company_id))
    assert lead is not None and lead.reason == "quota_exceeded"
    # Aucun 11e devis créé.
    quotes = check.scalars(select(Quote).where(Quote.company_id == company_id)).all()
    assert len(quotes) == 50
    check.close()


def test_quota_atteint_chatbot_repond_message_fige(env, monkeypatch):
    TestingSession, client = env
    public_id, item_id, company_id = _seed(TestingSession)
    _saturer_quota(TestingSession, company_id)

    # Aucun appel IA de conversation ne doit partir une fois le quota atteint.
    def interdit(**kwargs):
        raise AssertionError("appel IA alors que le quota est atteint")

    monkeypatch.setattr(chat_api.llm, "generate_reply", interdit)

    resp = client.post(
        "/api/v1/chat/message",
        json={"company_public_id": public_id, "message": "Bonjour, je veux repeindre mon salon"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["answer"] == chat_api._QUOTA_BLOCKED_MESSAGE
    assert body["buttons"] == []
    assert body["callback_form"] is True
    assert body["limit_reached"] is True
    session = {"session_uid": body["session_uid"], "session_token": body["session_token"]}

    # Le formulaire de rappel passe par /chat/quote : la demande devient un prospect.
    monkeypatch.setattr(extractor, "extract", lambda **kwargs: ExtractionResult(
        customer=ExtractedCustomer(first_name="Chloé", last_name="Petit", email="chloe@example.fr"),
        items=[],
    ))
    payload = {"company_public_id": public_id, "callback": True, **session,
               "message": "Mes coordonnées : Chloé Petit, chloe@example.fr, 0612345678"}
    resp = client.post("/api/v1/chat/quote", json=payload)
    assert resp.status_code == 200
    assert resp.json()["outcome"] == "lead"

    monkeypatch.setattr(extractor, "extract", interdit)
    retry = client.post("/api/v1/chat/quote", json=payload)
    assert retry.status_code == 200 and retry.json()["outcome"] == "lead"

    # Demande transmise : message figé, sans nouveau formulaire.
    resp = client.post(
        "/api/v1/chat/message",
        json={"company_public_id": public_id, "message": "Merci, et ensuite ?", **session},
    )
    body = resp.json()
    assert body["answer"] == chat_api._QUOTA_SENT_MESSAGE
    assert body["callback_form"] is False

    check = TestingSession()
    lead = check.scalars(select(Lead).where(Lead.company_id == company_id)).one()
    assert lead.reason == "quota_exceeded"
    assert (lead.email, lead.phone) == ("chloe@example.fr", "0612345678")
    assert len(check.scalars(select(Quote).where(Quote.company_id == company_id)).all()) == 50
    check.close()
