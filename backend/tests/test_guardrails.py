import pytest
from sqlalchemy import create_engine

from app.services.export_cells import safe_cell, fec_cell
from scripts.disposable import require_disposable


def test_refus_preserve_temoin(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("DISPOSABLE_DATABASE", "quottratest")
    with create_engine("sqlite://").begin() as conn:
        for name, result in (("DATABASE", "metier"), ("CURRENT_USER", "quottratest@localhost"), ("CURRENT_ROLE", "NONE")):
            conn.connection.create_function(name, 0, lambda value=result: value)
        conn.exec_driver_sql("CREATE TABLE temoin (id INTEGER)")
        conn.exec_driver_sql("INSERT INTO temoin VALUES (42)")
        with pytest.raises(RuntimeError, match="non autorisé"):
            require_disposable(conn, "test")
            conn.exec_driver_sql("DELETE FROM temoin")
        assert conn.exec_driver_sql("SELECT id FROM temoin").scalar() == 42


@pytest.mark.parametrize("text", ["=1", " +1", "@client", "-1", "\tvaleur", "\r\n=1"])
def test_exports(text):
    assert safe_cell(text).startswith("'")
    assert not any(c in fec_cell(text) for c in "\t\n\r")
