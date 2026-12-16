"""Factures : paiement partiel, pénalités, export comptable, Factur-X, récurrentes."""

import io
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.services.late_penalties import late_penalty
from app.services.recurring_invoices import add_period
from tests.conftest import register
from tests.test_invoices_api import _quote


def _invoice(client, headers, amount=1200, due_on=None):
    quote_id = _quote(client, headers)
    if quote_id is None:
        pytest.skip("envoi du devis indisponible dans cet environnement")
    body = {"quoteId": quote_id, "amount": amount}
    if due_on:
        body["dueOn"] = due_on
    r = client.post("/api/v1/invoices", json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def test_penalite_de_retard():
    assert late_penalty(Decimal(1000), date(2026, 1, 1), date(2026, 1, 1)) is None
    assert late_penalty(Decimal(0), date(2026, 1, 1), date(2026, 3, 1)) is None
    p = late_penalty(Decimal(1000), date(2026, 1, 1), date(2026, 1, 31))
    assert p.days == 30
    assert p.recovery_fee == Decimal(40)
    assert p.interest == (Decimal(1000) * p.rate / 100 * 30 / 365).quantize(Decimal("0.01"))


def test_periodes_recurrentes():
    assert add_period(date(2026, 1, 31), "monthly") == date(2026, 2, 28)
    assert add_period(date(2026, 2, 28), "monthly", 31) == date(2026, 3, 31)
    assert add_period(date(2026, 11, 15), "quarterly") == date(2027, 2, 15)
    assert add_period(date(2026, 5, 1), "yearly") == date(2027, 5, 1)


def test_echeance_et_acompte_regle_avant_solde(client):
    headers = register(client)
    quote_id = _quote(client, headers)
    assert quote_id is not None
    today = date.today()
    body = {"quoteId": quote_id, "kind": "acompte", "amount": 300}
    body["dueOn"] = (today - timedelta(days=1)).isoformat()
    rejected = client.post("/api/v1/invoices", json=body, headers=headers)
    assert rejected.status_code == 422
    body["dueOn"] = today.isoformat()
    deposit = client.post("/api/v1/invoices", json=body, headers=headers).json()
    paid = client.post(f"/api/v1/invoices/{deposit['id']}/payments", json={}, headers=headers).json()
    assert paid["status"] == "payee" and paid["amountDue"] == 0 and paid["paidAmount"] == 300
    # Le devis de 1 200 € conserve un solde facturable de 900 € après règlement.
    balance = {"quoteId": quote_id, "kind": "solde", "amount": 900}
    result = client.post("/api/v1/invoices", json=balance, headers=headers)
    assert result.status_code == 201 and result.json()["amountDue"] == 900


def test_paiement_partiel_et_reste_du(client):
    headers = register(client)
    invoice = _invoice(client, headers)
    assert invoice["amountDue"] == 1200 and not invoice["partiallyPaid"]
    r = client.post(f"/api/v1/invoices/{invoice['id']}/payments", json={"amount": 200}, headers=headers)
    body = r.json()
    assert body["status"] == "emise" and body["partiallyPaid"] and body["amountDue"] == 1000
    r = client.post(f"/api/v1/invoices/{invoice['id']}/payments", json={}, headers=headers)
    assert r.json()["status"] == "payee" and not r.json()["partiallyPaid"] and r.json()["amountDue"] == 0


def test_export_csv_et_fec(client):
    headers = register(client)
    invoice = _invoice(client, headers)
    client.post(f"/api/v1/invoices/{invoice['id']}/payments", json={"amount": 500}, headers=headers)
    client.post(f"/api/v1/invoices/{invoice['id']}/credit-note", json={"amount": 120, "reason": "Geste"}, headers=headers)

    r = client.get("/api/v1/invoices/export?format=csv", headers=headers)
    assert r.status_code == 200
    text = r.content.decode("utf-8-sig")
    assert invoice["reference"] in text and "1000,00" in text and "-120,00" in text

    r = client.get("/api/v1/invoices/export?format=fec", headers=headers)
    assert r.status_code == 200
    assert "FEC" in r.headers["content-disposition"]
    rows = [line.split("\t") for line in r.content.decode().strip().split("\r\n")]
    assert len(rows[0]) == 18
    # Écritures équilibrées, pièce par pièce.
    by_entry: dict[str, Decimal] = {}
    for row in rows[1:]:
        by_entry[row[2]] = by_entry.get(row[2], Decimal(0)) + Decimal(row[11].replace(",", ".")) - Decimal(row[12].replace(",", "."))
    assert by_entry and all(v == 0 for v in by_entry.values())
    assert {row[0] for row in rows[1:]} == {"VT", "BQ"}

    r = client.get("/api/v1/invoices/export?start=2026-12-31&end=2026-01-01", headers=headers)
    assert r.status_code == 422


def test_pdf_factur_x(client):
    headers = register(client)
    invoice = _invoice(client, headers)
    from pypdf import PdfReader

    pdf = client.get(f"/api/v1/invoices/{invoice['id']}/pdf", headers=headers).content
    reader = PdfReader(io.BytesIO(pdf))
    xml = reader.attachments["factur-x.xml"][0].decode()
    assert invoice["reference"] in xml and "<ram:GrandTotalAmount>1200.00" in xml
    assert "fx:ConformanceLevel" in reader.trailer["/Root"]["/Metadata"].get_object().get_data().decode()


def _recurring(**extra):
    return {
        "label": "Contrat d'entretien chaudière", "clientName": "Mme Durand",
        "clientEmail": "durand@example.fr", "clientAddress": "3 rue C, Lyon",
        "amount": 120, "frequency": "mensuelle", "nextOn": date.today().isoformat(), **extra,
    }


def test_factures_recurrentes(client, db_sessionmaker):
    headers = register(client)
    r = client.post("/api/v1/recurring-invoices", json=_recurring(), headers=headers)
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    assert client.post(
        "/api/v1/recurring-invoices",
        json=_recurring(nextOn=(date.today() - timedelta(days=1)).isoformat()), headers=headers,
    ).status_code == 422
    assert client.post(
        "/api/v1/recurring-invoices", json=_recurring(autoSend=True, clientEmail=None), headers=headers,
    ).status_code == 422

    from app.services.recurring_invoices import run_due

    with db_sessionmaker() as db:
        report = run_due(db)
        assert len(report.issued) == 1
        assert run_due(db).issued == []  # idempotent le même jour

    invoices = client.get("/api/v1/invoices", headers=headers).json()
    assert len(invoices) == 1
    assert invoices[0]["recurringId"] == rid and invoices[0]["amount"] == 120
    assert invoices[0]["customerAddress"] == "3 rue C, Lyon"
    listed = client.get("/api/v1/recurring-invoices", headers=headers).json()
    assert listed[0]["nextOn"] == add_period(date.today(), "monthly").isoformat()

    r = client.post(f"/api/v1/recurring-invoices/{rid}/issue", headers=headers)
    assert r.status_code == 201
    assert len(client.get("/api/v1/invoices", headers=headers).json()) == 2

    other = register(client, email="autre@example.com")
    assert client.delete(f"/api/v1/recurring-invoices/{rid}", headers=other).status_code == 404
    assert client.delete(f"/api/v1/recurring-invoices/{rid}", headers=headers).status_code == 204
    assert len(client.get("/api/v1/invoices", headers=headers).json()) == 2
