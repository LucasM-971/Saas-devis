"""Factur-X : XML CII EN 16931 construit sans base de données."""

import xml.etree.ElementTree as ET
from datetime import date
from decimal import Decimal
from types import SimpleNamespace as NS

import pytest

from app.services import facturx

NS_MAP = {
    "rsm": "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100",
    "ram": "urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100",
    "udt": "urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100",
    "qdt": "urn:un:unece:uncefact:data:standard:QualifiedDataType:100",
}


def _company(**kw):
    base = dict(
        name="Peinture Dupont & Fils", address="1 rue de la Paix, 75002 Paris",
        siret="123 456 789 00012", vat_number="FR12123456789", iban="FR76 3000 6000 0112 3456 7890 189",
        vat_exempt=False,
    )
    return NS(**{**base, **kw})


def _invoice(**kw):
    base = dict(
        reference="FAC-2026-0001", kind="final", amount=Decimal("1200.00"),
        issued_on=date(2026, 3, 1), due_on=date(2026, 3, 31), notes=None,
        customer_name="Mme Martin", customer_address="3 av. Foch, 69006 Lyon",
    )
    return NS(**{**base, **kw})


def _vat(rate, base, amount):
    return NS(rate=Decimal(rate), base=Decimal(base), amount=Decimal(amount))


def _parse(xml: bytes):
    return ET.fromstring(xml)


def _text(root, path):
    return root.find(path, NS_MAP).text


SUMMARY = ".//ram:SpecifiedTradeSettlementHeaderMonetarySummation/"


def test_facture_standard_tva_20():
    root = _parse(facturx.build_xml(_invoice(), None, _company(), [_vat(20, "1000", "200")]))
    assert _text(root, ".//ram:GuidelineSpecifiedDocumentContextParameter/ram:ID") == facturx.PROFILE
    assert _text(root, "rsm:ExchangedDocument/ram:ID") == "FAC-2026-0001"
    assert _text(root, "rsm:ExchangedDocument/ram:TypeCode") == "380"
    assert _text(root, "rsm:ExchangedDocument/ram:IssueDateTime/udt:DateTimeString") == "20260301"
    assert _text(root, SUMMARY + "ram:LineTotalAmount") == "1000.00"
    assert _text(root, SUMMARY + "ram:TaxTotalAmount") == "200.00"
    assert _text(root, SUMMARY + "ram:GrandTotalAmount") == "1200.00"
    assert _text(root, SUMMARY + "ram:DuePayableAmount") == "1200.00"
    assert _text(root, ".//ram:SpecifiedTradePaymentTerms//udt:DateTimeString") == "20260331"
    assert root.findall(".//ram:IncludedSupplyChainTradeLineItem", NS_MAP).__len__() == 1


def test_vendeur_siren_tva_iban():
    root = _parse(facturx.build_xml(_invoice(), None, _company(), [_vat(20, "1000", "200")]))
    seller = root.find(".//ram:SellerTradeParty", NS_MAP)
    assert seller.find("ram:Name", NS_MAP).text == "Peinture Dupont & Fils"  # échappé puis relu
    assert seller.find(".//ram:SpecifiedLegalOrganization/ram:ID", NS_MAP).text == "123456789"
    assert seller.find(".//ram:SpecifiedTaxRegistration/ram:ID", NS_MAP).text == "FR12123456789"
    assert _text(root, ".//ram:IBANID") == "FR7630006000011234567890189"


def test_plusieurs_taux_une_ligne_par_taux():
    vat = [_vat(20, "500", "100"), _vat("5.5", "400", "22")]
    root = _parse(facturx.build_xml(_invoice(amount=Decimal("1022")), None, _company(), vat))
    lignes = root.findall(".//ram:IncludedSupplyChainTradeLineItem", NS_MAP)
    assert len(lignes) == 2
    noms = [l.find(".//ram:SpecifiedTradeProduct/ram:Name", NS_MAP).text for l in lignes]
    assert noms == ["Prestations (TVA 20 %)", "Prestations (TVA 5.5 %)"]
    taux = [t.text for t in root.findall(".//ram:ApplicableHeaderTradeSettlement/ram:ApplicableTradeTax/ram:RateApplicablePercent", NS_MAP)]
    assert taux == ["20.00", "5.50"]
    assert _text(root, SUMMARY + "ram:LineTotalAmount") == "900.00"
    assert _text(root, SUMMARY + "ram:GrandTotalAmount") == "1022.00"


@pytest.mark.parametrize("company, vat", [(_company(vat_exempt=True), [_vat(20, "1", "0.2")]), (_company(), [])])
def test_franchise_en_base(company, vat):
    root = _parse(facturx.build_xml(_invoice(amount=Decimal("800")), None, company, vat))
    tax = root.find(".//ram:ApplicableHeaderTradeSettlement/ram:ApplicableTradeTax", NS_MAP)
    assert tax.find("ram:CategoryCode", NS_MAP).text == "E"
    assert tax.find("ram:ExemptionReasonCode", NS_MAP).text == "VATEX-FR-FRANCHISE"
    assert "293 B" in tax.find("ram:ExemptionReason", NS_MAP).text
    assert _text(root, SUMMARY + "ram:TaxTotalAmount") == "0.00"
    assert _text(root, SUMMARY + "ram:GrandTotalAmount") == "800.00"


def test_avoir_reference_facture_et_sans_iban():
    origine = _invoice(reference="FAC-2026-0001", issued_on=date(2026, 2, 10))
    avoir = _invoice(reference="AV-2026-0001", kind="credit")
    root = _parse(facturx.build_xml(avoir, None, _company(), [_vat(20, "100", "20")], credited=origine))
    assert _text(root, "rsm:ExchangedDocument/ram:TypeCode") == "381"
    ref = root.find(".//ram:InvoiceReferencedDocument", NS_MAP)
    assert ref.find("ram:IssuerAssignedID", NS_MAP).text == "FAC-2026-0001"
    assert ref.find(".//qdt:DateTimeString", NS_MAP).text == "20260210"
    assert root.find(".//ram:IBANID", NS_MAP) is None
    assert root.find(".//ram:SpecifiedTradeProduct/ram:Name", NS_MAP).text == "Avoir"


def test_acompte_avec_devis():
    quote = NS(reference="DEV-2026-0007", customer_address="Adresse devis", customer_email="client@example.com")
    root = _parse(facturx.build_xml(_invoice(kind="deposit"), quote, _company(), [_vat(20, "1000", "200")]))
    assert _text(root, "rsm:ExchangedDocument/ram:TypeCode") == "386"
    assert _text(root, ".//ram:SpecifiedTradeProduct/ram:Name") == "Acompte selon devis DEV-2026-0007"
    assert _text(root, ".//ram:BuyerOrderReferencedDocument/ram:IssuerAssignedID") == "DEV-2026-0007"
    buyer = root.find(".//ram:BuyerTradeParty", NS_MAP)
    assert buyer.find(".//ram:LineOne", NS_MAP).text == "Adresse devis"
    assert buyer.find(".//ram:URIID", NS_MAP).text == "client@example.com"


def test_champs_optionnels_absents():
    company = _company(siret=None, vat_number=None, iban=None, address=None)
    invoice = _invoice(due_on=None, customer_name=None, customer_address=None, notes="Merci <3")
    root = _parse(facturx.build_xml(invoice, None, company, [_vat(20, "1000", "200")]))
    assert root.find(".//ram:SpecifiedLegalOrganization", NS_MAP) is None
    assert root.find(".//ram:SpecifiedTaxRegistration", NS_MAP) is None
    assert root.find(".//ram:SpecifiedTradeSettlementPaymentMeans", NS_MAP) is None
    assert root.find(".//ram:LineOne", NS_MAP) is None
    assert _text(root, ".//ram:BuyerTradeParty/ram:Name") == "Client"
    assert _text(root, ".//ram:SpecifiedTradePaymentTerms/ram:Description") == "Paiement à réception"
    assert _text(root, ".//ram:IncludedNote/ram:Content") == "Merci <3"


def test_xmp_bien_forme():
    root = ET.fromstring(facturx.XMP)
    assert facturx.FILENAME.encode() in facturx.XMP
    assert root.tag.endswith("RDF")
