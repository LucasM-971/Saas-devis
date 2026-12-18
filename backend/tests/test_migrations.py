"""Les migrations Alembic produisent exactement le schéma des modèles."""

from alembic.config import Config
from sqlalchemy import inspect

import app.models  # noqa: F401  (enregistre les modèles dans Base.metadata)
from alembic import command
from app.database import Base
from tests.conftest import TEST_URL, forget_test_tables, make_test_engine


def test_migrations_depuis_base_vide(monkeypatch):
    engine = make_test_engine()
    forget_test_tables()
    # Base réellement vide : ni tables applicatives, ni pointeur alembic.
    Base.metadata.drop_all(engine)
    with engine.begin() as conn:
        conn.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")

    # alembic/env.py lit settings.database_url : on le pointe sur la base de test.
    monkeypatch.setattr("app.config.settings.database_url", TEST_URL)
    config = Config("alembic.ini")
    try:
        command.upgrade(config, "f7b9c2d5e6a8")
        _insert_legacy_invoice(engine)
        command.upgrade(config, "head")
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
        # Base vide : le test suivant recrée le schéma.
        with engine.begin() as conn:
            conn.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")
        Base.metadata.drop_all(engine)


def _insert_legacy_invoice(engine):
    """Insère via le schéma réel de la révision intermédiaire, pas via les modèles :
    les défauts Python des colonnes ajoutées plus tard casseraient l'INSERT."""
    from datetime import date

    from sqlalchemy import MetaData, Table

    meta = MetaData()
    companies = Table("companies", meta, autoload_with=engine)
    invoices = Table("invoices", meta, autoload_with=engine)
    with engine.begin() as conn:
        company_id = conn.execute(companies.insert().values(**{
            **_model_defaults(companies), "name": "Fixture", "public_id": "fixture", "slug": "fixture",
        })).inserted_primary_key[0]
        conn.execute(invoices.insert().values(**{
            **_model_defaults(invoices), "company_id": company_id, "reference": "OLD", "kind": "final",
            "status": "issued", "amount": 10, "issued_on": date.today(), "payment_token": "ancien",
            "document_pdf": b"original", "document_snapshot": {"payment_link": "https://app.test/payer/ancien"},
        }))


def _model_defaults(table):
    """Défauts scalaires des modèles, limités aux colonnes présentes à cette révision."""
    model = Base.metadata.tables[table.name]
    values = {}
    for column in table.columns:
        default = model.columns[column.name].default if column.name in model.columns else None
        if default is not None and default.is_scalar:
            values[column.name] = default.arg
        elif default is not None and default.is_callable:
            values[column.name] = default.arg(None)
    return values
