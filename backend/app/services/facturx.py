"""Factur-X : XML CII (profil EN 16931) joint au PDF/A-3 de la facture.

Le PDF reste lisible tel quel ; le XML embarqué rend la facture exploitable par les
plateformes de facturation électronique (réforme 2026-2027). Une ligne par taux de TVA,
au montant HT de la facture : les montants du XML sont exactement ceux du PDF.
"""

from datetime import date
from decimal import Decimal
from xml.sax.saxutils import escape

from app.models import Company, Invoice, Quote

PROFILE = "urn:cen.eu:en16931:2017"
FILENAME = "factur-x.xml"
CONFORMANCE = "EN 16931"

# UNTDID 1001 : 380 facture, 381 avoir, 386 facture d'acompte.
_TYPE_CODES = {"final": "380", "credit": "381", "deposit": "386"}


def _d(value: date) -> str:
    return f'<udt:DateTimeString format="102">{value.strftime("%Y%m%d")}</udt:DateTimeString>'


def _a(value: Decimal) -> str:
    return f"{Decimal(value):.2f}"


def _t(value: str | None) -> str:
    return escape(value or "")


def _address(address: str | None) -> str:
    line = f"<ram:LineOne>{_t(address)}</ram:LineOne>" if address else ""
    return f"<ram:PostalTradeAddress>{line}<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>"


def build_xml(
    invoice: Invoice,
    quote: Quote | None,
    company: Company,
    vat: list,  # list[InvoiceVat] (invoice_pdf.invoice_vat)
    *,
    credited: Invoice | None = None,
) -> bytes:
    amount = Decimal(invoice.amount)
    exempt = company.vat_exempt or not vat
    # Franchise en base : une seule ligne, catégorie E (exonérée), taux 0.
    buckets = (
        [(Decimal(0), amount, Decimal(0))]
        if exempt
        else [(Decimal(v.rate), Decimal(v.base), Decimal(v.amount)) for v in vat]
    )
    ht = sum((b[1] for b in buckets), Decimal(0))
    tax = sum((b[2] for b in buckets), Decimal(0))
    category = "E" if exempt else "S"
    label = (
        "Avoir" if invoice.kind == "credit"
        else "Acompte" if invoice.kind == "deposit"
        else "Prestations"
    )
    if quote is not None:
        label += f" selon devis {quote.reference}"

    lines = "".join(
        f"""
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>{i}</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>{_t(label)}{f" (TVA {rate:g} %)" if len(buckets) > 1 else ""}</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>{_a(base)}</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>{category}</ram:CategoryCode>
          <ram:RateApplicablePercent>{_a(rate)}</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>{_a(base)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>"""
        for i, (rate, base, _) in enumerate(buckets, start=1)
    )
    exemption = "<ram:ExemptionReason>TVA non applicable, art. 293 B du CGI</ram:ExemptionReason>" if exempt else ""
    exemption_code = "<ram:ExemptionReasonCode>VATEX-FR-FRANCHISE</ram:ExemptionReasonCode>" if exempt else ""
    taxes = "".join(
        f"""
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>{_a(vat_amount)}</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>{exemption}
        <ram:BasisAmount>{_a(base)}</ram:BasisAmount>
        <ram:CategoryCode>{category}</ram:CategoryCode>{exemption_code}
        <ram:RateApplicablePercent>{_a(rate)}</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>"""
        for rate, base, vat_amount in buckets
    )

    siren = "".join(c for c in (company.siret or "") if c.isdigit())[:9]
    seller_ids = (
        f'<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">{siren}</ram:ID></ram:SpecifiedLegalOrganization>'
        if siren else ""
    )
    seller_vat = (
        f'<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">{_t(company.vat_number)}</ram:ID></ram:SpecifiedTaxRegistration>'
        if company.vat_number else ""
    )
    buyer_address = (quote.customer_address if quote is not None else None) or invoice.customer_address
    buyer_email = quote.customer_email if quote is not None else None
    buyer_contact = (
        f'<ram:URIUniversalCommunication><ram:URIID schemeID="EM">{_t(buyer_email)}</ram:URIID></ram:URIUniversalCommunication>'
        if buyer_email else ""
    )
    iban = "".join((company.iban or "").split())
    means = (
        f"""<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>{_t(iban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>"""
        if iban and invoice.kind != "credit" else ""
    )
    terms = (
        f"<ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime>{_d(invoice.due_on)}</ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>"
        if invoice.due_on else
        "<ram:SpecifiedTradePaymentTerms><ram:Description>Paiement à réception</ram:Description></ram:SpecifiedTradePaymentTerms>"
    )
    referenced = (
        f"""<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>{_t(credited.reference)}</ram:IssuerAssignedID>
        <ram:FormattedIssueDateTime><qdt:DateTimeString format="102">{credited.issued_on.strftime("%Y%m%d")}</qdt:DateTimeString></ram:FormattedIssueDateTime>
      </ram:InvoiceReferencedDocument>"""
        if credited is not None else ""
    )
    notes = f"<ram:IncludedNote><ram:Content>{_t(invoice.notes)}</ram:Content></ram:IncludedNote>" if invoice.notes else ""
    order = (
        f"<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>{_t(quote.reference)}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>"
        if quote is not None else ""
    )

    xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>{PROFILE}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>{_t(invoice.reference)}</ram:ID>
    <ram:TypeCode>{_TYPE_CODES[invoice.kind]}</ram:TypeCode>
    <ram:IssueDateTime>{_d(invoice.issued_on)}</ram:IssueDateTime>{notes}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>{lines}
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>{_t(company.name)}</ram:Name>{seller_ids}
        {_address(company.address)}{seller_vat}
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>{_t(invoice.customer_name or "Client")}</ram:Name>
        {_address(buyer_address)}{buyer_contact}
      </ram:BuyerTradeParty>{order}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeDelivery/>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      {means}{taxes}
      {terms}
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>{_a(ht)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>{_a(ht)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">{_a(tax)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>{_a(ht + tax)}</ram:GrandTotalAmount>
        <ram:DuePayableAmount>{_a(ht + tax)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>{referenced}
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
"""
    return xml.encode("utf-8")


# Extension XMP exigée par Factur-X (déclaration du schéma fx + valeurs).
XMP = f"""<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
    <fx:DocumentType>INVOICE</fx:DocumentType>
    <fx:DocumentFileName>{FILENAME}</fx:DocumentFileName>
    <fx:Version>1.0</fx:Version>
    <fx:ConformanceLevel>{CONFORMANCE}</fx:ConformanceLevel>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
      xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
    <pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource">
      <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
      <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
      <pdfaSchema:prefix>fx</pdfaSchema:prefix>
      <pdfaSchema:property><rdf:Seq>
        <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentFileName</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Name of the embedded XML invoice file</pdfaProperty:description></rdf:li>
        <rdf:li rdf:parseType="Resource"><pdfaProperty:name>DocumentType</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>INVOICE</pdfaProperty:description></rdf:li>
        <rdf:li rdf:parseType="Resource"><pdfaProperty:name>Version</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Version of the Factur-X XML schema</pdfaProperty:description></rdf:li>
        <rdf:li rdf:parseType="Resource"><pdfaProperty:name>ConformanceLevel</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>Conformance level of the embedded XML</pdfaProperty:description></rdf:li>
      </rdf:Seq></pdfaSchema:property>
    </rdf:li></rdf:Bag></pdfaExtension:schemas>
  </rdf:Description>
</rdf:RDF>""".encode()
