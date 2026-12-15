"""Paramètres de paiement des factures, propres à chaque entreprise."""

from datetime import date
from decimal import Decimal

from tests.conftest import register

IBAN = "FR7630006000011234567890189"


def test_parametrage_et_validation(client):
    headers = register(client)
    url = "/api/v1/companies/current"

    def update(**payload):
        return client.patch(url, headers=headers, json={**payload, "paymentPassword": "motdepasse1234!"})

    missing_password = client.patch(url, headers=headers, json={"paymentMethods": ["carte"]})
    assert missing_password.status_code == 422 and missing_password.json()["code"] == 10020
    assert update(paymentMethods=["virement"]).status_code == 422
    assert update(paymentMethods=["bitcoin"]).status_code == 422
    assert update(iban="FR7630006000011234567890188").status_code == 422
    assert update(paymentLinkUrl="http://pay.example").status_code == 422

    r = update(
        paymentMethods=["virement", "cheque", "lien"],
        iban="fr76 3000 6000 0112 3456 7890 189", bic="agrifrpp",
        paymentLinkUrl="https://buy.stripe.com/test", paymentInstructions="Réf. facture SVP",
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["paymentMethods"] == ["virement", "cheque", "lien"]
    assert body["iban"] == IBAN and body["bic"] == "AGRIFRPP"

    assert IBAN not in client.get("/api/v1/auth/me", headers=headers).text
    assert client.get(url, headers=headers).json()["iban"] == IBAN
    r = update(paymentMethods=[], iban="")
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


def test_un_admin_ne_change_pas_les_moyens_de_paiement(client, db_sessionmaker):
    from sqlalchemy import select

    from app.models import Membership

    headers = register(client)
    with db_sessionmaker() as db:
        db.scalar(select(Membership)).role = "admin"
        db.commit()
    url = "/api/v1/companies/current"
    assert client.patch(url, headers=headers, json={"name": "Autre nom"}).status_code == 200
    assert client.patch(url, headers=headers, json={
        "paymentMethods": ["lien"], "paymentPassword": "motdepasse1234!",
    }).status_code == 403


def test_iban_chiffre_en_base_et_masque_pour_les_non_admins(client, db_sessionmaker):
    from sqlalchemy import select, text

    from app.models import Membership

    headers = register(client)
    url = "/api/v1/companies/current"
    r = client.patch(url, headers=headers, json={
        "paymentMethods": ["virement"], "iban": IBAN, "bic": "AGRIFRPP",
        "paymentPassword": "motdepasse1234!",
    })
    assert r.status_code == 200 and r.json()["iban"] == IBAN

    with db_sessionmaker() as db:
        raw_iban, raw_bic = db.execute(text("SELECT iban, bic FROM companies")).one()
        assert raw_iban.startswith("enc1:") and IBAN not in raw_iban
        assert raw_bic.startswith("enc1:") and "AGRIFRPP" not in raw_bic
        db.scalar(select(Membership)).role = "member"
        db.commit()

    body = client.get(url, headers=headers).json()
    assert body["iban"] == "FR76 •••• •••• 0189" and body["bic"] is None


def test_chiffrement_relit_le_clair_herite():
    from app.core.field_crypto import decrypt_value, encrypt_value

    assert decrypt_value(IBAN) == IBAN
    token = encrypt_value(IBAN)
    assert token != encrypt_value(IBAN)  # IV aléatoire
    assert decrypt_value(token) == IBAN and encrypt_value(token) == token
