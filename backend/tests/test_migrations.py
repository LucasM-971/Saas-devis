"""Les migrations Alembic produisent exactement le schéma des modèles."""

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from tests.conftest import TEST_URL, make_test_engine

import app.models  # noqa: F401  (enregistre les modèles dans Base.metadata)
from app.database import Base

def test_migrations_depuis_base_vide(monkeypatch):
    engine = make_test_engine()
    # Base réellement vide : ni tables applicatives, ni pointeur alembic.
    Base.metadata.drop_all(engine)
    with engine.begin() as conn:
        conn.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")

    # alembic/env.py lit settings.database_url : on le pointe sur la base de test.
    monkeypatch.setattr("app.config.settings.database_url", TEST_URL)
    config = Config("alembic.ini")
    command.upgrade(config, "f7b9c2d5e6a8")
    from datetime import date
    from app.models import Company, Invoice
    with engine.begin() as conn:
        company_id = conn.execute(Company.__table__.insert().values(
            name="Fixture", public_id="fixture", slug="fixture",
        )).inserted_primary_key[0]
        conn.execute(Invoice.__table__.insert().values(
            company_id=company_id, reference="OLD", kind="final", status="issued", amount=10,
            issued_on=date.today(), payment_token="ancien", document_pdf=b"original",
            document_snapshot={"payment_link": "https://app.test/payer/ancien"},
        ))
    command.upgrade(config, "head")
    try:
        with engine.connect() as conn:
            row = conn.exec_driver_sql(
                "SELECT payment_token, document_pdf, document_snapshot FROM invoices WHERE reference='OLD'"
            ).one()
            assert row[0] is None and row[1] == b"original" and "ancien" not in row[2]
        inspector = inspect(engine)
        migrated_tables = set(inspector.get_table_names()) - {"alembic_version"}
        model_tables = set(Base.metadata.tables.keys())
        assert migrated_tables == model_tables, (
            f"tables migrées ≠ modèles : manquantes {model_tables - migrated_tables}, "
            f"en trop {migrated_tables - model_tables}"
        )
        for table in sorted(model_tables):
            migrated_cols = {c["name"] for c in inspector.get_columns(table)}
            model_cols = {c.name for c in Base.metadata.tables[table].columns}
            assert migrated_cols == model_cols, (
                f"colonnes divergentes sur {table} : "
                f"manquantes {model_cols - migrated_cols}, en trop {migrated_cols - model_cols}"
            )
    finally:
        # Rend la base aux autres tests (leurs fixtures font create_all/drop_all).
        with engine.begin() as conn:
            conn.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")
        Base.metadata.drop_all(engine)
