"""Paramètres de paiement des factures, propres à chaque entreprise."""

from datetime import date
from decimal import Decimal

from tests.conftest import register

IBAN = "FR7630006000011234567890189"


def test_parametrage_et_validation(client):
    headers = register(client)
    url = "/api/v1/companies/current"

    r = client.patch(url, json={"paymentMethods": ["virement"]}, headers=headers)
    assert r.status_code == 422  # virement sans IBAN
    r = client.patch(url, json={"paymentMethods": ["bitcoin"]}, headers=headers)
    assert r.status_code == 422
    r = client.patch(url, json={"iban": "FR7630006000011234567890188"}, headers=headers)
    assert r.status_code == 422
    r = client.patch(url, json={"paymentLinkUrl": "http://pay.example"}, headers=headers)
    assert r.status_code == 422

    r = client.patch(url, json={
        "paymentMethods": ["virement", "cheque", "lien"],
        "iban": "fr76 3000 6000 0112 3456 7890 189", "bic": "agrifrpp",
        "paymentLinkUrl": "https://buy.stripe.com/test", "paymentInstructions": "Réf. facture SVP",
    }, headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["paymentMethods"] == ["virement", "cheque", "lien"]
    assert body["iban"] == IBAN and body["bic"] == "AGRIFRPP"

    # Effacer les moyens puis l'IBAN est accepté.
    r = client.patch(url, json={"paymentMethods": [], "iban": ""}, headers=headers)
    assert r.status_code == 200 and r.json()["iban"] is None


def test_facture_et_email_affichent_le_reglement():
    from app.models import Company, Invoice
    from app.services.invoice_pdf import render_invoice_html
    from app.services.payment_info import online_payment_url, payment_lines

    company = Company(name="Acme", vat_exempt=False, default_vat_rate=Decimal("0.2"),
                      payment_methods="virement,cheque,lien", iban=IBAN, bic="AGRIFRPP",
                      payment_link_url="https://buy.stripe.com/test")
    invoice = Invoice(reference="FAC-1", kind="final", status="issued", amount=Decimal(120),
                      issued_on=date(2026, 1, 2), customer_name="Jean")
    lines = payment_lines(company)
    assert "IBAN FR76 3000 6000 0112 3456 7890 189" in lines[0]
    assert lines[1] == "Chèque à l'ordre de Acme"
    assert online_payment_url(company) == "https://buy.stripe.com/test"

    html = render_invoice_html(invoice, None, company)
    assert "Règlement" in html and "FR76 3000" in html
    invoice.status = "paid"
    assert "Règlement" not in render_invoice_html(invoice, None, company)
