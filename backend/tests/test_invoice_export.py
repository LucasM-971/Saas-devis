"""Export comptable (CSV et FEC) avec une session factice : pas de base nécessaire."""

import csv
import io
from datetime import date
from decimal import Decimal
from types import SimpleNamespace as NS

import pytest

from app.services import invoice_export as ie

START, END = date(2026, 1, 1), date(2026, 12, 31)


class FakeDB:
    """Renvoie, dans l'ordre, les résultats prévus pour chaque appel à scalars()."""

    def __init__(self, scalars=(), objects=None):
        self._scalars = list(scalars)
        self._objects = objects or {}

    def scalars(self, _query):
        return iter(self._scalars.pop(0))

    def get(self, _model, ident):
        return self._objects.get(ident)


def _inv(id, reference, kind="final", amount="1200", status="issued", **kw):
    base = dict(
        id=id, reference=reference, kind=kind, amount=Decimal(amount), status=status,
        customer_name="Martin", issued_on=date(2026, 3, 1), due_on=date(2026, 3, 31),
        quote_id=None, credited_invoice_id=None,
    )
    return NS(**{**base, **kw})


@pytest.fixture
def patched(monkeypatch):
    def setup(invoices, vat_by_id):
        monkeypatch.setattr(ie, "_invoices", lambda db, cid, s, e: invoices)
        monkeypatch.setattr(ie, "_vat_lines", lambda db, inv, company: vat_by_id[inv.id])
    return setup


COMPANY = NS(id=1, siret="123 456 789 00012")


@pytest.mark.parametrize(
    "rate, compte",
    [(20, "445712"), (10, "445711"), ("5.5", "445713"), ("5.50", "445713"), ("2.1", "445710")],
)
def test_compte_tva(rate, compte):
    assert ie._vat_account(Decimal(rate)) == compte


def test_montant_francais():
    assert ie._fr(Decimal("1234.5")) == "1234,50"
    assert ie._fr(Decimal("-3")) == "-3,00"


def test_nom_fichier_fec():
    assert ie.fec_filename(COMPANY, END) == "123456789FEC20261231.txt"
    assert ie.fec_filename(NS(siret=None), END) == "000000000FEC20261231.txt"


def test_export_csv(patched):
    facture = _inv(1, "FAC-2026-0001", status="paid")
    avoir = _inv(2, "AV-2026-0001", kind="credit", amount="120", due_on=None,
                 customer_name="=HYPERLINK()", credited_invoice_id=1)
    patched([facture, avoir], {
        1: [(Decimal(20), Decimal("1000"), Decimal("200"))],
        2: [(Decimal(20), Decimal("100"), Decimal("20"))],
    })
    db = FakeDB(scalars=[[Decimal("1200")], []], objects={1: facture})

    out = ie.export_csv(db, COMPANY, START, END)
    assert out.startswith("﻿")
    rows = list(csv.reader(io.StringIO(out[1:]), delimiter=";"))
    assert rows[0][0] == "Référence"
    assert rows[1] == ["FAC-2026-0001", "Facture", "Payée", "Martin", "01/03/2026", "31/03/2026",
                       "1000,00", "200,00", "1200,00", "1200,00", ""]
    assert rows[2] == ["AV-2026-0001", "Avoir", "Émise", "'=HYPERLINK()", "01/03/2026", "",
                       "-100,00", "-20,00", "-120,00", "0,00", "FAC-2026-0001"]


def _fec_rows(out):
    lines = out.split("\r\n")
    assert lines[-1] == ""
    rows = [l.split("\t") for l in lines[:-1]]
    assert rows[0] == ie.FEC_COLUMNS
    assert all(len(r) == 18 for r in rows)
    return [dict(zip(ie.FEC_COLUMNS, r)) for r in rows[1:]]


def _amount(s):
    return Decimal(s.replace(",", "."))


def test_export_fec_ecritures_equilibrees(patched):
    facture = _inv(1, "FAC-2026-0001", amount="1022")
    avoir = _inv(2, "AV-2026-0001", kind="credit", amount="120")
    patched([facture, avoir], {
        1: [(Decimal(20), Decimal("500"), Decimal("100")), (Decimal("5.5"), Decimal("400"), Decimal("22"))],
        2: [(Decimal(20), Decimal("100"), Decimal("20"))],
    })
    paiements = [
        NS(invoice_id=1, amount=Decimal("500"), method="transfer", paid_on=date(2026, 4, 2)),
        NS(invoice_id=1, amount=Decimal("100"), method="cash", paid_on=date(2026, 4, 3)),
        NS(invoice_id=99, amount=Decimal("1"), method="card", paid_on=date(2026, 4, 3)),  # inconnue
    ]
    db = FakeDB(scalars=[[facture, avoir], paiements])

    rows = _fec_rows(ie.export_fec(db, COMPANY, START, END))
    ecritures = {}
    for r in rows:
        ecritures.setdefault(r["EcritureNum"], []).append(r)
    assert list(ecritures) == ["VT000001", "VT000002", "BQ000003", "CA000004"]

    for lignes in ecritures.values():
        assert sum(_amount(l["Debit"]) for l in lignes) == sum(_amount(l["Credit"]) for l in lignes)

    vente = ecritures["VT000001"]
    assert [l["CompteNum"] for l in vente] == ["411000", "706000", "445712", "706000", "445713"]
    assert vente[0]["Debit"] == "1022,00" and vente[0]["CompAuxNum"] == "CMARTIN"
    assert vente[0]["EcritureDate"] == "20260301"

    # Avoir : écriture inversée (crédit client).
    assert ecritures["VT000002"][0]["Credit"] == "120,00"
    assert ecritures["VT000002"][1]["Debit"] == "100,00"

    assert ecritures["BQ000003"][0]["CompteNum"] == "512000"
    assert ecritures["CA000004"][0]["CompteNum"] == "530000"
    assert ecritures["CA000004"][0]["EcritureLib"].startswith("Règlement espèces")


def test_fec_sans_tva_pas_de_ligne_tva(patched):
    facture = _inv(1, "FAC-1", amount="800", customer_name="Nom\tavec\ttab")
    patched([facture], {1: [(Decimal(0), Decimal("800"), Decimal(0))]})
    rows = _fec_rows(ie.export_fec(FakeDB(scalars=[[facture], []]), COMPANY, START, END))
    assert [r["CompteNum"] for r in rows] == ["411000", "706000"]
    assert rows[0]["CompAuxLib"] == "Nom avec tab"
