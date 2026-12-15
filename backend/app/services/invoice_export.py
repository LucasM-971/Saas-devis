"""Export comptable des ventes : CSV lisible (tableur) ou écritures au format FEC.

FEC (art. A47 A-1 du LPF) : 18 colonnes séparées par des tabulations, montants à virgule,
dates AAAAMMJJ. Ce n'est pas le FEC complet de l'entreprise (il vient du logiciel
comptable), mais le journal des ventes et des encaissements, prêt à importer par
l'expert-comptable.
"""

import csv
import io
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.services.export_cells import safe_cell, fec_cell
from app.models import Company, Invoice, InvoicePayment, Quote
from app.services.invoice_pdf import invoice_vat

FEC_COLUMNS = [
    "JournalCode", "JournalLib", "EcritureNum", "EcritureDate", "CompteNum", "CompteLib",
    "CompAuxNum", "CompAuxLib", "PieceRef", "PieceDate", "EcritureLib", "Debit", "Credit",
    "EcritureLet", "DateLet", "ValidDate", "Montantdevise", "Idevise",
]
_KIND_LABEL = {"deposit": "Acompte", "final": "Facture", "credit": "Avoir"}
_STATUS_LABEL = {"issued": "Émise", "paid": "Payée", "cancelled": "Annulée"}
_METHOD_LABEL = {
    "transfer": "Virement", "check": "Chèque", "cash": "Espèces", "card": "Carte", "other": "Autre",
}
# Comptes du plan comptable général.
SALES_ACCOUNT = "706000"  # prestations de services
CUSTOMER_ACCOUNT = "411000"
BANK_ACCOUNT = "512000"
CASH_ACCOUNT = "530000"


def _vat_account(rate: Decimal) -> str:
    # 445712 : TVA 20 %, 445711 : 10 %, 445713 : 5,5 % — sous-comptes usuels de 44571.
    return {Decimal(20): "445712", Decimal(10): "445711", Decimal("5.5"): "445713"}.get(
        Decimal(rate).normalize(), "445710"
    )


def _fr(amount: Decimal) -> str:
    return f"{Decimal(amount):.2f}".replace(".", ",")


def _invoices(db: Session, company_id: int, start: date, end: date) -> list[Invoice]:
    return list(db.scalars(
        select(Invoice).where(
            Invoice.company_id == company_id, Invoice.issued_on >= start, Invoice.issued_on <= end,
        ).order_by(Invoice.issued_on, Invoice.id)
    ))


def _vat_lines(db: Session, invoice: Invoice, company: Company) -> list[tuple[Decimal, Decimal, Decimal]]:
    quote = db.get(Quote, invoice.quote_id) if invoice.quote_id else None
    vat = invoice_vat(invoice, quote, company)
    if not vat:
        return [(Decimal(0), Decimal(invoice.amount), Decimal(0))]
    return [(v.rate, v.base, v.amount) for v in vat]


def export_csv(db: Session, company: Company, start: date, end: date) -> str:
    out = io.StringIO()
    writer = csv.writer(out, delimiter=";")
    writer.writerow([
        "Référence", "Type", "Statut", "Client", "Date d'émission", "Échéance", "Montant HT",
        "TVA", "Montant TTC", "Encaissé", "Facture corrigée",
    ])
    for invoice in _invoices(db, company.id, start, end):
        lines = _vat_lines(db, invoice, company)
        sign = -1 if invoice.kind == "credit" else 1
        paid = sum(
            db.scalars(select(InvoicePayment.amount).where(InvoicePayment.invoice_id == invoice.id)),
            Decimal(0),
        )
        corrected = db.get(Invoice, invoice.credited_invoice_id) if invoice.credited_invoice_id else None
        writer.writerow([
            safe_cell(invoice.reference), _KIND_LABEL[invoice.kind], _STATUS_LABEL[invoice.status],
            safe_cell(invoice.customer_name or ""), invoice.issued_on.strftime("%d/%m/%Y"),
            invoice.due_on.strftime("%d/%m/%Y") if invoice.due_on else "",
            _fr(sign * sum((b for _, b, _ in lines), Decimal(0))),
            _fr(sign * sum((v for _, _, v in lines), Decimal(0))),
            _fr(sign * Decimal(invoice.amount)), _fr(paid),
            safe_cell(corrected.reference) if corrected else "",
        ])
    # BOM : Excel ouvre le fichier en UTF-8 (accents).
    return "﻿" + out.getvalue()


def export_fec(db: Session, company: Company, start: date, end: date) -> str:
    rows: list[list[str]] = []
    num = 0

    def entry(journal: str, journal_lib: str, day: date, piece: str, label: str,
              lines: list[tuple[str, str, str, str, Decimal, Decimal]]) -> None:
        nonlocal num
        num += 1
        for account, account_lib, aux, aux_lib, debit, credit in lines:
            rows.append([
                journal, journal_lib, f"{journal}{num:06d}", day.strftime("%Y%m%d"), account,
                account_lib, aux, aux_lib, piece, day.strftime("%Y%m%d"), label[:200],
                _fr(debit), _fr(credit), "", "", day.strftime("%Y%m%d"), "", "",
            ])

    invoices = _invoices(db, company.id, start, end)
    for invoice in invoices:
        client = invoice.customer_name or "Client"
        lines = _vat_lines(db, invoice, company)
        total = Decimal(invoice.amount)
        credit_note = invoice.kind == "credit"
        label = f"{_KIND_LABEL[invoice.kind]} {invoice.reference} {client}"
        # Facture : débit client / crédit ventes et TVA. Avoir : l'inverse.
        movements = [(CUSTOMER_ACCOUNT, "Clients", "C" + client[:16].upper(), client,
                      Decimal(0) if credit_note else total, total if credit_note else Decimal(0))]
        for rate, base, vat in lines:
            movements.append((SALES_ACCOUNT, "Prestations de services", "", "",
                              base if credit_note else Decimal(0), Decimal(0) if credit_note else base))
            if vat:
                movements.append((_vat_account(rate), f"TVA collectée {rate:g} %", "", "",
                                  vat if credit_note else Decimal(0), Decimal(0) if credit_note else vat))
        entry("VT", "Ventes", invoice.issued_on, invoice.reference, label, movements)

    by_id = {i.id: i for i in db.scalars(select(Invoice).where(Invoice.company_id == company.id))}
    payments = db.scalars(
        select(InvoicePayment).where(
            InvoicePayment.company_id == company.id,
            InvoicePayment.paid_on >= start, InvoicePayment.paid_on <= end,
        ).order_by(InvoicePayment.paid_on, InvoicePayment.id)
    )
    for p in payments:
        invoice = by_id.get(p.invoice_id)
        if invoice is None:
            continue
        client = invoice.customer_name or "Client"
        cash = p.method == "cash"
        entry(
            "CA" if cash else "BQ", "Caisse" if cash else "Banque", p.paid_on, invoice.reference,
            f"Règlement {_METHOD_LABEL[p.method].lower()} {invoice.reference} {client}",
            [
                (CASH_ACCOUNT if cash else BANK_ACCOUNT, "Caisse" if cash else "Banque", "", "",
                 Decimal(p.amount), Decimal(0)),
                (CUSTOMER_ACCOUNT, "Clients", "C" + client[:16].upper(), client,
                 Decimal(0), Decimal(p.amount)),
            ],
        )

    out = io.StringIO()
    out.write("\t".join(FEC_COLUMNS) + "\r\n")
    for row in rows:
        out.write("\t".join(fec_cell(c) for c in row) + "\r\n")
    return out.getvalue()


def fec_filename(company: Company, end: date) -> str:
    siren = "".join(c for c in (company.siret or "") if c.isdigit())[:9] or "000000000"
    return f"{siren}FEC{end.strftime('%Y%m%d')}.txt"
