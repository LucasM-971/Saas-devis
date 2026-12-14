"""Rendu d'une facture (acompte ou solde) en HTML puis PDF, à partir de son devis.

Mentions obligatoires d'une facture (CGI art. 242 nonies A, C. com. L441-9 et L441-10,
C. assur. L243-2) : numéro unique, dates, identité complète des deux parties, détail HT /
TVA par taux / TTC, échéance, pénalités de retard, indemnité de recouvrement, escompte,
assurance décennale, et rappel des acomptes déjà facturés sur une facture de solde.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Company, Invoice, Quote
from app.services import facturx, stripe_connect
from app.services.payment_info import payment_lines
from app.services.quote_pdf import (
    _CSS,
    PdfUnavailable,
    _data_only_fetcher,
    _esc,
    _eur,
    _fmt_qty,
    _identity_lines,
    _lines_rows,
    _mixed_rates,
    _template_chrome,
    _template_css,
    _vat_buckets,
)

_CENT = Decimal("0.01")


@dataclass(frozen=True)
class InvoiceVat:
    rate: Decimal
    base: Decimal
    amount: Decimal


def _q(value: Decimal) -> Decimal:
    return value.quantize(_CENT, rounding=ROUND_HALF_UP)


# TVA de la facture : celle du devis au prorata du montant facturé (TTC).
# Le dernier taux absorbe l'écart d'arrondi pour que HT + TVA = TTC au centime.
def invoice_vat(invoice: Invoice, quote: Quote | None, company: Company) -> list[InvoiceVat]:
    amount = Decimal(invoice.amount)
    if company.vat_exempt:
        return []
    if quote is None or not quote.total:
        rate = Decimal(company.default_vat_rate or Decimal("0.2")) * 100
        base = _q(amount / (1 + rate / 100))
        return [InvoiceVat(rate, base, amount - base)]
    ratio = amount / Decimal(quote.total)
    buckets = _vat_buckets(quote)
    result: list[InvoiceVat] = []
    remaining = amount
    for i, b in enumerate(buckets):
        if i == len(buckets) - 1:
            vat = _q(b.amount * ratio)
            base = remaining - vat
        else:
            base, vat = _q(b.base * ratio), _q(b.amount * ratio)
            remaining -= base + vat
        result.append(InvoiceVat(b.rate, base, vat))
    return result


def _client_block(invoice: Invoice, quote: Quote | None) -> str:
    bits = [_esc(invoice.customer_name or "Client")]
    if quote is None and invoice.customer_address:
        bits.append(_esc(invoice.customer_address))
    if quote is not None:
        if quote.customer_address:
            bits.append(_esc(quote.customer_address))
        if quote.customer_email:
            bits.append(_esc(quote.customer_email))
    return "<br/>".join(bits)


def _totals(invoice: Invoice, vat: list[InvoiceVat], company: Company, label: str) -> str:
    amount = Decimal(invoice.amount)
    ht = sum((v.base for v in vat), Decimal(0)) if vat else amount
    rows = [f"<tr><td>{label} HT</td><td class='num'>{_eur(ht)}</td></tr>"]
    if company.vat_exempt:
        rows.append("<tr><td colspan='2' class='muted'>TVA non applicable, art. 293 B du CGI</td></tr>")
        rows.append(f"<tr class='grand'><td>Net à payer</td><td class='num'>{_eur(amount)}</td></tr>")
    else:
        for v in vat:
            base = f" sur {_eur(v.base)}" if len(vat) > 1 else ""
            rows.append(f"<tr><td>TVA {_fmt_qty(v.rate)} %{base}</td><td class='num'>{_eur(v.amount)}</td></tr>")
        rows.append(f"<tr class='grand'><td>Net à payer TTC</td><td class='num'>{_eur(amount)}</td></tr>")
    return "".join(rows)


def _payment_mentions(invoice: Invoice, quote: Quote | None) -> list[str]:
    due = (
        f"Date d'échéance : {invoice.due_on.strftime('%d/%m/%Y')}."
        if invoice.due_on
        else "Paiement à réception de la facture."
    )
    mentions = [due]
    if quote is not None and quote.payment_terms:
        mentions.append(f"Modalités de paiement : {_esc(quote.payment_terms)}")
    mentions += [
        "Pas d'escompte pour paiement anticipé.",
        "En cas de retard de paiement, des pénalités sont exigibles au taux d'intérêt appliqué "
        "par la Banque centrale européenne à son opération de refinancement la plus récente, "
        "majoré de 10 points (C. com. art. L441-10).",
        "Client professionnel : indemnité forfaitaire pour frais de recouvrement de 40 € "
        "(C. com. art. D441-5).",
    ]
    return mentions


def _company_mentions(company: Company) -> list[str]:
    mentions: list[str] = []
    if company.insurance_name:
        insurance = f"Assurance décennale : {_esc(company.insurance_name)}"
        if company.insurance_contract:
            insurance += f", contrat n° {_esc(company.insurance_contract)}"
        if company.insurance_coverage:
            insurance += f" — couverture : {_esc(company.insurance_coverage)}"
        mentions.append(insurance)
    if company.mediator_name:
        mediator = f"Médiateur de la consommation : {_esc(company.mediator_name)}"
        if company.mediator_url:
            mediator += f" ({_esc(company.mediator_url)})"
        mentions.append(mediator)
    return mentions


def render_invoice_html(
    invoice: Invoice,
    quote: Quote | None,
    company: Company,
    previous: list[Invoice] | None = None,
    template: dict | None = None,
    credited: Invoice | None = None,
) -> str:
    """`previous` : acomptes non annulés émis avant cette facture sur le même devis.
    `template` : modèle de devis actif (couleur, logo, papier à en-tête, pied de page)."""
    previous = previous or []
    template = template or {}
    logo_center, logo_left, logo_right, footer_html = _template_chrome(template)
    vat = invoice_vat(invoice, quote, company)
    is_deposit = invoice.kind == "deposit"
    is_credit = invoice.kind == "credit"
    title = "Avoir" if is_credit else ("Facture d'acompte" if is_deposit else "Facture")
    quote_ref = (
        f"devis {_esc(quote.reference)} du {quote.created_at.strftime('%d/%m/%Y')}"
        if quote is not None and quote.created_at
        else (f"devis {_esc(quote.reference)}" if quote is not None else "")
    )

    if is_credit:
        target = (
            f"facture {_esc(credited.reference)} du {credited.issued_on.strftime('%d/%m/%Y')}"
            if credited is not None
            else "facture d'origine"
        )
        full = credited is not None and Decimal(invoice.amount) == Decimal(credited.amount)
        label = f"{'Annulation' if full else 'Avoir partiel'} de la {target}"
        ht = sum((v.base for v in vat), Decimal(0)) if vat else Decimal(invoice.amount)
        detail = f"""
  <table class="lines">
    <tr><th>Désignation</th><th class="num">Montant HT</th></tr>
    <tr><td>{label}</td><td class="num">{_eur(ht)}</td></tr>
  </table>"""
        if credited is not None:
            detail += (
                f"<div class='muted' style='margin-top:6px'>Montant de la facture d'origine : "
                f"{_eur(credited.amount)} TTC</div>"
            )
        totals = _totals(invoice, vat, company, "Total de l'avoir").replace(
            "Net à payer", "Montant de l'avoir"
        )
    elif is_deposit or quote is None:
        pct = (
            f" de {_fmt_qty(_q(Decimal(invoice.amount) * 100 / Decimal(quote.total)))} %"
            if quote is not None and quote.total
            else ""
        )
        label = f"Acompte{pct} sur {quote_ref}" if is_deposit and quote_ref else "Prestations"
        ht = sum((v.base for v in vat), Decimal(0)) if vat else Decimal(invoice.amount)
        detail = f"""
  <table class="lines">
    <tr><th>Désignation</th><th class="num">Montant HT</th></tr>
    <tr><td>{label}</td><td class="num">{_eur(ht)}</td></tr>
  </table>"""
        if is_deposit and quote is not None:
            detail += f"""
  <div class="block-title">Rappel du devis</div>
  <table class="lines">
    <tr><th>Désignation</th><th class="num">Qté</th><th>Unité</th>
        <th class="num">PU HT</th>{"<th class='num'>TVA</th>" if _mixed_rates(quote) else ""}<th class="num">Total HT</th></tr>
    {_lines_rows(quote)}
  </table>
  <div class="muted" style="margin-top:6px">Montant total du devis : {_eur(quote.total)} TTC</div>"""
        totals = _totals(invoice, vat, company, "Total")
    else:
        deductions = "".join(
            f"<tr><td>Acompte {_esc(p.reference)} du {p.issued_on.strftime('%d/%m/%Y')}</td>"
            f"<td class='num'>−{_eur(p.amount)}</td></tr>"
            for p in previous
        )
        detail = f"""
  <table class="lines">
    <tr><th>Désignation</th><th class="num">Qté</th><th>Unité</th>
        <th class="num">PU HT</th>{"<th class='num'>TVA</th>" if _mixed_rates(quote) else ""}<th class="num">Total HT</th></tr>
    {_lines_rows(quote)}
  </table>
  <table class="totals">
    <tr><td>Total des travaux {"" if company.vat_exempt else "TTC"}</td><td class="num">{_eur(quote.total)}</td></tr>
    {deductions}
  </table>"""
        totals = _totals(invoice, vat, company, "Montant de la présente facture")

    site = quote.site_address or quote.customer_address if quote is not None else None
    operation = ["Nature de l'opération : prestation de services."]
    if quote_ref:
        operation.append(f"Travaux réalisés selon le {quote_ref}.")
    if site:
        operation.append(f"Lieu d'exécution : {_esc(site)}")
    if quote is not None and quote.execution_delay:
        operation.append(f"Période d'exécution : {_esc(quote.execution_delay)}")

    legal = (
        [
            (
                "Avoir venant en déduction de la facture d'origine : montant à déduire d'un "
                "prochain règlement ou à rembourser."
            )
        ]
        if is_credit
        else _payment_mentions(invoice, quote)
    ) + _company_mentions(company)
    pay = payment_lines(company) if invoice.status == "issued" and not is_credit else []
    card_url = stripe_connect.card_payment_url(company, invoice) if invoice.status == "issued" else None
    if card_url:
        pay = [f"Carte bancaire en ligne : {card_url}", *pay]
    payment = (
        "<div class='block-title'>Règlement</div><div>"
        + "<br/>".join(_esc(line) for line in pay)
        + "</div>"
        if pay
        else ""
    )
    notes = (
        f"<div class='block-title'>{'Motif' if is_credit else 'Notes'}</div><div>{_esc(invoice.notes)}</div>" if invoice.notes else ""
    )
    status = "<div class='muted'>Acquittée le " + invoice.paid_on.strftime("%d/%m/%Y") + "</div>" \
        if invoice.status == "paid" and invoice.paid_on else ""
    cancelled = (
        "<div style='color:#be123c;font-weight:bold'>FACTURE ANNULÉE</div>"
        if invoice.status == "cancelled"
        else ""
    )

    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><style>{_CSS}
{_template_css(template)}</style></head><body>
  {logo_center}
  <div class="header">
    <div>
      {logo_left}
      <h1>{_esc(company.name)}</h1>
      <div class="identity muted">{"<br/>".join(_identity_lines(company))}</div>
    </div>
    <div style="text-align:right">
      {logo_right}
      <h1>{title} {_esc(invoice.reference)}</h1>
      <div class="muted">Émise le {invoice.issued_on.strftime('%d/%m/%Y')}</div>
      {status}{cancelled}
    </div>
  </div>

  <div class="block-title">{"Client" if is_credit else "Facturé à"}</div>
  <div>{_client_block(invoice, quote)}</div>

  <div class="block-title">Opération</div>
  <div>{"<br/>".join(operation)}</div>

  <div class="block-title">Détail</div>
  {detail}
  <table class="totals">{totals}</table>
  {payment}
  {notes}

  <div class="legal">{"<br/>".join(legal)}</div>
  {footer_html}
</body></html>"""


def render_invoice_pdf(
    invoice: Invoice,
    quote: Quote | None,
    company: Company,
    previous: list[Invoice] | None = None,
    template: dict | None = None,
    credited: Invoice | None = None,
) -> bytes:
    """PDF/A-3 Factur-X : le XML de la facture (profil EN 16931) est joint au PDF."""
    try:
        from weasyprint import HTML, Attachment
    except Exception as exc:
        raise PdfUnavailable(str(exc)) from exc
    xml = facturx.build_xml(
        invoice, quote, company, invoice_vat(invoice, quote, company), credited=credited
    )
    document = HTML(
        string=render_invoice_html(invoice, quote, company, previous, template, credited),
        url_fetcher=_data_only_fetcher(),
    ).render()
    document.metadata.title = f"{invoice.reference} — {company.name}"
    document.metadata.xmp_metadata.append(facturx.XMP)
    return document.write_pdf(
        pdf_variant="pdf/a-3b",
        attachments=[Attachment(
            string=xml, name=facturx.FILENAME, description="Factur-X",
            relationship="Alternative",
        )],
    )


# Acomptes non annulés émis avant un solde sur le même devis (rappelés et déduits).
def previous_deposits(db: Session, invoice: Invoice, quote: Quote | None) -> list[Invoice]:
    if quote is None or invoice.kind != "final":
        return []
    return list(
        db.scalars(
            select(Invoice)
            .where(
                Invoice.quote_id == quote.id,
                Invoice.kind == "deposit",
                Invoice.status != "cancelled",
                Invoice.id < invoice.id,
            )
            .order_by(Invoice.id)
            .with_for_update()
        ).all()
    )
