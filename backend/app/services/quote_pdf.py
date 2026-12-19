"""Rendu du devis en HTML puis PDF (WeasyPrint).

Mentions légales affichées seulement si renseignées. Le modèle de devis (Premium)
apporte logo, couleur, fond et pied de page ; les mentions obligatoires restent
toujours présentes, même si le modèle les masque dans l'aperçu du dashboard.
"""

import html as html_lib
import re
from decimal import Decimal
from io import BytesIO

from app.core.template_image import template_image as _image
from app.models import Company, Quote
from app.services.pricing_engine import compute_discount, compute_vat_breakdown
from app.services.quote_offers import LABELS, alternatives


class PdfUnavailable(RuntimeError):
    """WeasyPrint (ou ses dépendances système pango/cairo) est absent."""


_UNIT_LABELS = {"m2": "m²", "ml": "ml", "m3": "m³", "unit": "u", "hour": "h", "flat": "forfait"}

_CSS = """
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: Helvetica, Arial, sans-serif; font-size: 11px; color: #0f172a; }
  h1 { font-size: 20px; margin: 0 0 2px; }
  .muted { color: #64748b; }
  .header { display: flex; justify-content: space-between; margin-bottom: 24px; }
  .identity { font-size: 10px; line-height: 1.5; }
  .block-title { font-size: 10px; text-transform: uppercase; letter-spacing: 1px;
                 color: #64748b; margin: 18px 0 6px; }
  table.lines { width: 100%; border-collapse: collapse; margin-top: 6px; }
  table.lines th { text-align: left; font-size: 10px; text-transform: uppercase;
                   color: #64748b; padding: 6px 8px; border-bottom: 1px solid #cbd5e1; }
  table.lines td { padding: 6px 8px; border-bottom: 1px solid #f1f5f9; }
  td.num, th.num { text-align: right; }
  table.totals { margin-top: 12px; margin-left: auto; border-collapse: collapse; }
  table.totals td { padding: 3px 8px; }
  table.totals tr.grand td { font-weight: bold; font-size: 13px;
                             border-top: 1px solid #0f172a; padding-top: 6px; }
  .legal { margin-top: 26px; font-size: 9px; color: #64748b; line-height: 1.6; }
  .signature { margin-top: 30px; border: 1px solid #cbd5e1; border-radius: 4px;
               padding: 10px 12px; width: 60%; }
  .signature .line { margin-top: 28px; border-top: 1px dotted #94a3b8;
                     padding-top: 4px; font-size: 9px; color: #64748b; }
"""


def _esc(value: object) -> str:
    return html_lib.escape(str(value))


_HEX_COLOR = re.compile(r"^#(?:[0-9a-fA-F]{3}){1,2}$")
# Images du modèle : data URL raster uniquement (ni SVG, ni URL distante).



def _template_css(template: dict) -> str:
    rules = [
        ".logo { max-height: 20mm; max-width: 60mm; margin-bottom: 6px; }",
        ".logo-center { text-align: center; margin-bottom: 10px; }",
        ".footer-text { margin-top: 16px; font-size: 10px; color: #475569; }",
    ]
    accent = template.get("accentColor")
    if isinstance(accent, str) and _HEX_COLOR.match(accent):
        rules.append(
            f"h1, .block-title {{ color: {accent}; }}"
            f" table.lines th {{ border-bottom-color: {accent}; }}"
            f" table.totals tr.grand td {{ border-top-color: {accent}; }}"
        )
    background = _image(template.get("backgroundImageUrl"))
    if background:
        # Papier à en-tête importé : couvre toute la feuille A4, marges comprises.
        rules.append(
            f"@page {{ background-image: url('{background}'); background-repeat: no-repeat;"
            " background-size: 100% 100%; }"
        )
    return "\n".join(rules)


# Logo (centre / gauche / droite) et pied de page du modèle, partagés devis et factures.
def _template_chrome(template: dict) -> tuple[str, str, str, str]:
    logo = _image(template.get("logoDataUrl"))
    position = template.get("logoPosition", "left")
    logo_tag = f'<img class="logo" src="{logo}" alt=""/>' if logo else ""
    logo_center = f'<div class="logo-center">{logo_tag}</div>' if position == "center" else ""
    logo_left = logo_tag if position not in ("center", "right") else ""
    logo_right = logo_tag if position == "right" else ""
    footer = template.get("footerText")
    footer_html = (
        f"<div class='footer-text'>{_esc(footer)}</div>"
        if isinstance(footer, str) and footer.strip()
        else ""
    )
    return logo_center, logo_left, logo_right, footer_html


def _eur(value: Decimal | float) -> str:
    return f"{Decimal(value):.2f}".replace(".", ",") + " €"


# Supprime les zéros de fin (20.00 → 20, 5.50 → 5,5).
def _fmt_qty(value: Decimal) -> str:
    text = f"{Decimal(value):f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text.replace(".", ",")


# Lignes d'identité de l'émetteur : seules les informations renseignées sortent.
def _identity_lines(company: Company) -> list[str]:
    lines: list[str] = []
    legal_bits = [b for b in [company.legal_form, company.share_capital] if b]
    if legal_bits:
        lines.append(" — capital ".join(_esc(b) for b in legal_bits))
    if company.address:
        lines.append(_esc(company.address))
    contact_bits = [b for b in [company.contact_phone, company.contact_email] if b]
    if contact_bits:
        lines.append(" · ".join(_esc(b) for b in contact_bits))
    if company.siret:
        label = "SIREN" if len("".join(company.siret.split())) == 9 else "SIRET"
        lines.append(f"{label} : {_esc(company.siret)}")
    if company.rcs_rm:
        lines.append(_esc(company.rcs_rm))
    if company.ape_code:
        lines.append(f"Code APE : {_esc(company.ape_code)}")
    if company.vat_number:
        lines.append(f"TVA intracommunautaire : {_esc(company.vat_number)}")
    return lines


def _vat_buckets(quote: Quote):
    discount = compute_discount(
        quote.subtotal, quote.discount_type, quote.discount_value or Decimal(0)
    )
    return compute_vat_breakdown(list(quote.lines), quote.tax_rate, quote.subtotal, discount)


def _line_rate(quote: Quote, line) -> Decimal:
    return line.tax_rate if line.tax_rate is not None else quote.tax_rate


# Plusieurs taux sur le devis : on affiche une colonne TVA par ligne.
def _mixed_rates(quote: Quote) -> bool:
    return len({_line_rate(quote, line) for line in quote.lines}) > 1


def _lines_rows(quote: Quote) -> str:
    mixed = _mixed_rates(quote)
    return "".join(
        "<tr>"
        f"<td>{_esc(line.label)}</td>"
        f"<td class='num'>{_fmt_qty(line.quantity)}</td>"
        f"<td>{_UNIT_LABELS.get(line.unit, _esc(line.unit))}</td>"
        f"<td class='num'>{_eur(line.unit_price)}</td>"
        + (f"<td class='num'>{_fmt_qty(_line_rate(quote, line))} %</td>" if mixed else "")
        + f"<td class='num'>{_eur(line.line_total)}</td>"
        "</tr>"
        for line in sorted(quote.lines, key=lambda x: x.position)
    )


def _totals_rows(quote: Quote, company: Company) -> str:
    discount = compute_discount(
        quote.subtotal, quote.discount_type, quote.discount_value or Decimal(0)
    )
    net = quote.subtotal - discount
    rows = [f"<tr><td>Sous-total HT</td><td class='num'>{_eur(quote.subtotal)}</td></tr>"]
    if discount > 0:
        label = "Remise"
        if quote.discount_type == "percent":
            label += f" ({_fmt_qty(quote.discount_value)} %)"
        rows.append(f"<tr><td>{label}</td><td class='num'>−{_eur(discount)}</td></tr>")
        rows.append(f"<tr><td>Net HT</td><td class='num'>{_eur(net)}</td></tr>")
    if company.vat_exempt:
        # Mention obligatoire de la franchise en base (art. 293 B du CGI).
        rows.append(
            "<tr><td colspan='2' class='muted'>TVA non applicable, "
            "art. 293 B du CGI</td></tr>"
        )
        rows.append(f"<tr class='grand'><td>Total</td><td class='num'>{_eur(quote.total)}</td></tr>")
    else:
        buckets = _vat_buckets(quote)
        for bucket in buckets:
            base = f" sur {_eur(bucket.base)}" if len(buckets) > 1 else ""
            rows.append(
                f"<tr><td>TVA {_fmt_qty(bucket.rate)} %{base}</td>"
                f"<td class='num'>{_eur(bucket.amount)}</td></tr>"
            )
        rows.append(
            f"<tr class='grand'><td>Total TTC</td><td class='num'>{_eur(quote.total)}</td></tr>"
        )
    return "".join(rows)


# Assurance décennale et médiateur de la consommation
def _legal_mentions(company: Company, quote: Quote) -> str:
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
    if quote.valid_until:
        validity = f"Devis valable jusqu'au {quote.valid_until.strftime('%d/%m/%Y')}."
    else:
        validity = "Devis valable 30 jours à compter de sa date d'émission."
    mentions.append(validity + " Devis gratuit.")
    rates = {_line_rate(quote, line) for line in quote.lines} or {quote.tax_rate}
    if not company.vat_exempt and any(0 < (r or 0) < 20 for r in rates):
        mentions.append(
            "Taux de TVA réduit applicable aux travaux dans un logement achevé depuis plus de "
            "2 ans, sous réserve de la remise par le client de l'attestation prévue à "
            "l'article 279-0 bis du CGI."
        )
    mentions.append(_RETRACTATION)
    return "<br/>".join(mentions)


# Contrat conclu à distance (chat + e-mail) : C. conso L221-5, L221-18, L221-25.
_RETRACTATION = (
    "<b>Droit de rétractation</b> : si vous êtes un particulier, vous disposez d'un délai de "
    "14 jours à compter de l'acceptation du devis pour vous rétracter, sans motif ni frais, "
    "en adressant à l'entreprise le formulaire ci-dessous ou toute déclaration dénuée "
    "d'ambiguïté. Si vous demandez expressément que les travaux commencent avant la fin de "
    "ce délai, vous devrez payer les prestations déjà réalisées ; vous perdez ce droit une "
    "fois les travaux entièrement exécutés avec votre accord."
)

_FORMULAIRE_RETRACTATION = """
  <div class="legal" style="page-break-before:always">
    <div class="block-title">Formulaire de rétractation</div>
    <div>(Veuillez compléter et renvoyer le présent formulaire uniquement si vous souhaitez
    vous rétracter du contrat.)</div>
    <div>À l'attention de {company} — {address}{email} :</div>
    <div>Je vous notifie par la présente ma rétractation du contrat portant sur la prestation
    de services ci-dessous : devis {reference}.</div>
    <div>Accepté le : ____ / ____ / ________</div>
    <div>Nom du client : ______________________________</div>
    <div>Adresse du client : ______________________________</div>
    <div>Signature du client (uniquement en cas de notification sur papier) :</div>
    <div>Date : ____ / ____ / ________</div>
  </div>"""


def _retractation_form(quote: Quote, company: Company) -> str:
    return _FORMULAIRE_RETRACTATION.format(
        company=_esc(company.name),
        address=_esc(company.address or ""),
        email=f", {_esc(company.contact_email)}" if company.contact_email else "",
        reference=_esc(quote.reference),
    )


def _offer_table(quote: Quote, company: Company, title: str) -> str:
    return f"""  <div class="block-title">{title}</div>
  <table class="lines">
    <tr><th>Désignation</th><th class="num">Qté</th><th>Unité</th>
        <th class="num">PU HT</th>{"<th class='num'>TVA</th>" if _mixed_rates(quote) else ""}<th class="num">Total HT</th></tr>
    {_lines_rows(quote)}
  </table>

  <table class="totals">{_totals_rows(quote, company)}</table>
"""


def _offer_tables(quote: Quote, company: Company) -> str:
    if not quote.offers:
        title = LABELS.get(quote.selected_offer, "Détail des prestations")
        return _offer_table(quote, company, title)
    options = {**alternatives(quote), "standard": quote}
    return "<p>Choisissez une seule formule. Les montants ne se cumulent pas.</p>" + "".join(
        _offer_table(options[key], company, "Formule " + label)
        for key, label in LABELS.items()
    ) + "<p>Formule retenue : ______________________________</p>"


def render_quote_html(quote: Quote, company: Company, template: dict | None = None) -> str:
    template = template or {}
    client_name = " ".join(
        p for p in [quote.customer_first_name, quote.customer_last_name] if p
    ) or "Client"
    client_bits = [_esc(client_name)]
    if quote.customer_email and template.get("showClientEmail", True) is not False:
        client_bits.append(_esc(quote.customer_email))
    if quote.customer_phone:
        client_bits.append(_esc(quote.customer_phone))
    if quote.customer_address:
        client_bits.append(_esc(quote.customer_address))
    site = quote.site_address or quote.customer_address
    conditions = []
    if site:
        conditions.append(f"Lieu d'exécution des travaux : {_esc(site)}")
    if quote.execution_delay:
        conditions.append(f"Date de début et durée des travaux : {_esc(quote.execution_delay)}")
    if quote.payment_terms:
        conditions.append(f"Modalités de paiement : {_esc(quote.payment_terms)}")
    conditions_html = (
        f"<div class='block-title'>{_esc(template.get('conditionsTitle') or 'Conditions')}</div><div>"
        + "<br/>".join(conditions)
        + "</div>"
        if conditions
        else ""
    )
    identity = "<br/>".join(_identity_lines(company))
    issued = quote.created_at.strftime("%d/%m/%Y") if quote.created_at else ""
    notes_text = quote.notes or template.get("conditionsText") or ""
    notes = (
        f"<div class='block-title'>Notes</div><div>{_esc(notes_text)}</div>"
        if notes_text
        else ""
    )
    logo_center, logo_left, logo_right, footer_html = _template_chrome(template)
    return f"""<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><style>{_CSS}
{_template_css(template)}</style></head><body>
  {logo_center}
  <div class="header">
    <div>
      {logo_left}
      <h1>{_esc(company.name)}</h1>
      <div class="identity muted">{identity}</div>
    </div>
    <div style="text-align:right">
      {logo_right}
      <h1>Devis {_esc(quote.reference)}</h1>
      <div class="muted">Émis le {issued}</div>
    </div>
  </div>

  <div class="block-title">Adressé à</div>
  <div>{" · ".join(client_bits)}</div>

  {_offer_tables(quote, company)}
  {conditions_html}
  {notes}
  {footer_html}

  <div class="signature">
    <div>Mention manuscrite « Devis reçu avant l'exécution des travaux, bon pour accord »,
    date et signature du client :</div>
    <div class="line">Fait le ____ / ____ / ________</div>
  </div>

  <div class="legal">{_legal_mentions(company, quote)}</div>
  {_retractation_form(quote, company)}
</body></html>"""


# Aucune ressource externe dans le PDF : seules les images intégrées (data:) sont lues.
def _data_only_fetcher():
    try:
        from weasyprint.urls import URLFetcher

        return URLFetcher(allowed_protocols={"data"})
    except ImportError:  # WeasyPrint plus ancien : fetcher sous forme de fonction
        from weasyprint import default_url_fetcher

        def fetch(url, *args, **kwargs):
            if not url.startswith("data:"):
                raise ValueError("Ressource externe refusée dans le PDF")
            return default_url_fetcher(url, *args, **kwargs)

        return fetch


def render_quote_pdf(quote: Quote, company: Company, template: dict | None = None) -> bytes:
    try:
        from weasyprint import HTML  # import paresseux : dépendances système lourdes
    except Exception as exc:  # ImportError ou OSError (pango/cairo absents)
        raise PdfUnavailable(str(exc)) from exc
    if template:
        from app.services.quote_canvas import render_canvas

        return render_canvas(quote, company, template, HTML, _data_only_fetcher())
    return HTML(
        string=render_quote_html(quote, company, template), url_fetcher=_data_only_fetcher()
    ).write_pdf()


def render_quote_acceptance_pdf(quote: Quote) -> bytes:
    """Reprend les pages présentées et ajoute une attestation avec les coordonnées confirmées."""
    try:
        from pypdf import PdfWriter
        from weasyprint import HTML

        name = " ".join(p for p in (quote.customer_first_name, quote.customer_last_name) if p)
        details = "".join(
            f"<p>{label} : {_esc(value)}</p>"
            for label, value in (
                ("Formule retenue", LABELS.get(quote.selected_offer)),
                ("Total TTC", _eur(quote.total) if quote.selected_offer else None),
                ("Client", name), ("Adresse", quote.customer_address),
                ("Chantier", quote.site_address), ("E-mail", quote.customer_email),
                ("Téléphone", quote.customer_phone),
            )
            if value
        )
        attestation = HTML(
            string=f"""<!doctype html><html lang="fr"><meta charset="utf-8">
            <h1>Acceptation du devis {_esc(quote.reference)}</h1>
            <p>Bon pour accord enregistré le {quote.customer_decision_at:%d/%m/%Y à %H:%M} UTC.</p>
            {details}</html>""",
            url_fetcher=_data_only_fetcher(),
        ).write_pdf()
        with PdfWriter() as writer, BytesIO() as output:
            writer.append(BytesIO(quote.sent_pdf))
            writer.append(BytesIO(attestation))
            writer.write(output)
            return output.getvalue()
    except Exception as exc:
        raise PdfUnavailable("Rendu de l'attestation indisponible") from exc
