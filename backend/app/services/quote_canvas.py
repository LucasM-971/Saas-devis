"""Feuilles A4 du modèle libre. Les coordonnées du dashboard sont en points PDF."""

import math
import re
from html import escape

from app.core.template_image import template_image
from app.services.quote_offers import LABELS, alternatives

# Modèles enregistrés avant l'ajout du canevas et blocs manquants.
_DEFAULTS = {
    "logo": (40, 28, 110, 46),
    "company_name": (40, 80, 260, 16),
    "company_details": (40, 98, 270, 74),
    "quote_label": (380, 32, 175, 30),
    "meta_block": (355, 72, 200, 40),
    "client_block": (340, 120, 215, 64),
    "table": (40, 196, 515, 120),
    "totals_block": (360, 440, 195, 82),
    "conditions": (40, 560, 300, 60),
    "signature": (375, 646, 180, 88),
    "legal_block": (40, 748, 515, 50),
    "footer_text": (40, 812, 515, 16),
}
_COLUMNS = {"label": "Désignation", "quantity": "Qté", "unit": "Unité", "unitPrice": "PU HT", "total": "Total HT"}
_DECOR = {"image", "shape_line", "shape_rect", "shape_triangle", "shape_ellipse"}
_CSS_CANVAS = """
@page sheet {size:A4; margin:0}
.sheet {page:sheet; position:relative; height:841.88pt; width:595.27pt; overflow:hidden; break-after:page}
.sheet, .details {font:9pt/1.2 Helvetica,Arial,sans-serif; color:#141414; overflow-wrap:anywhere}
.sheet * {box-sizing:border-box}
.sheet img, .sheet svg {display:block; width:100%; height:100%}
.items, .amounts {border-collapse:collapse; width:100%; font-size:inherit; color:inherit}
.items tr {break-inside:avoid}
.items td,.items th {padding:5pt}
.amounts td {padding:0 0 3pt}
.amounts .grand {font-size:1.22em; font-weight:bold; border-top:.5pt solid}
.amounts .grand td {padding-top:4pt}
.details {break-before:page}
"""

def _num(val, default, low, high):
    if type(val) not in (int, float) or not low <= val <= high or not math.isfinite(val):
        return default
    return val


def _color(val, default="transparent"):
    return val if isinstance(val, str) and re.fullmatch(r"#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?", val) else default


def _layout(template):
    seen = set()
    for el in [*(template.get("canvasLayout") or []), *({"type": k} for k in _DEFAULTS)]:
        if not isinstance(el, dict) or not isinstance(el.get("type"), str):
            continue
        kind = el["type"]
        if kind in _DEFAULTS:
            if kind in seen:
                continue
            seen.add(kind)
        elif kind not in _DECOR and kind != "custom_text":
            continue
        if not el.get("visible", True) and kind not in ("table", "totals_block"):
            continue
        defaults = _DEFAULTS.get(kind, (0, 0, 100, 24))
        x, y, w, h = (_num(el.get(key), d, 0, bound) for key, d, bound in zip("xywh", defaults, (595, 842, 595, 842)))
        yield {**el, "x": x, "y": y, "w": max(1, w), "h": max(1, h)}


def _image(src, fit):
    data = template_image(src)
    return f'<img style="object-fit:{fit}" src="{data}">' if data else ""


def _custom(el):
    kind = el["type"]
    if kind == "image":
        return _image(el.get("src"), "fill")
    if kind == "custom_text":
        font = {"times": "serif", "courier": "monospace"}.get(str(el.get("fontFamily")), "sans-serif")
        align = el.get("align") if el.get("align") in ("center", "right") else "left"
        size = _num(el.get("fontSize"), 11, 1, 500)
        lh = _num(el.get("lineHeight"), 1.2, 0.1, 5)
        style = f"font:{size}pt/{lh} {font};text-align:{align};white-space:pre-wrap;"
        if el.get("bold"):
            style += "font-weight:bold;"
        if el.get("italic"):
            style += "font-style:italic;"
        if el.get("underline"):
            style += "text-decoration:underline;"
        text = str(el.get("content") or "")
        return f'<div style="{style}">{escape(text.upper() if el.get("uppercase") else text)}</div>'
    w, h = el["w"], el["h"]
    sw = _num(el.get("strokeWidth"), 2 if kind == "shape_line" else 0, 0, 100)
    stroke = _color(el.get("stroke"), "#111" if kind == "shape_line" else "none")
    fill = _color(el.get("fill"), "none")
    dash = f'stroke-dasharray="{sw*3} {sw*2}"' if el.get("dashed") and sw else ""
    r = _num(el.get("radius"), 0, 0, 595)
    shape = {
        "shape_line": f'line x1="0" x2="{w}" y1="{h/2}" y2="{h/2}"',
        "shape_triangle": f'polygon points="{w/2},0 {w},{h} 0,{h}"',
        "shape_rect": f'rect width="{w}" height="{h}" rx="{r}"',
        "shape_ellipse": f'ellipse cx="{w/2}" cy="{h/2}" rx="{w/2}" ry="{h/2}"',
    }[kind]
    return (f'<svg viewBox="0 0 {w} {h}" preserveAspectRatio="none">'
            f'<{shape} fill="{fill}" stroke="{stroke}" stroke-width="{sw}" {dash}/></svg>')


def _items(q, el, accent, start, stop, marker):
    from app.services.quote_pdf import _UNIT_LABELS, _eur, _fmt_qty, _line_rate, _mixed_rates

    st = el.get("tableStyle")
    st = st if isinstance(st, dict) else {}
    cols = {}
    raw = st.get("columns")
    for col in raw if isinstance(raw, list) else []:
        if isinstance(col, dict) and isinstance(key := col.get("key"), str) and key in _COLUMNS:
            cols[key] = str(col.get("label", _COLUMNS[key])) if col.get("visible", True) else None
    for key, label in _COLUMNS.items():
        cols.setdefault(key, label)
    cols = {k: v for k, v in cols.items() if v is not None} or _COLUMNS.copy()
    if _mixed_rates(q):
        cols["vat"] = "TVA"
    border = _color(st.get("border"), "")
    rule = f"border:.5pt solid {border};" if border else ""
    stripe = _color(st.get("stripe", "#f5f5f5"))
    text = _color(st.get("textColor"), "#3c3c3c")
    bg = _color(st.get("headBg"), accent)
    head = _color(st.get("headColor"), "#fff")

    def cells(tag, values):
        result = []
        for key in cols:
            align = {"label": "left", "unit": "center"}.get(key, "right")
            result.append(f'<{tag} style="{rule}text-align:{align}">{escape(values[key])}</{tag}>')
        return "".join(result)

    rows = [f'<table class="items" style="color:{text}">']
    if st.get("showHead", True):
        rows.append(f'<thead style="background:{bg};color:{head}"><tr>{cells("th", cols)}</tr></thead>')
    rows.append("<tbody>")
    for i, line in enumerate(sorted(q.lines, key=lambda x: x.position)[start:stop], start):
        values = dict(label=line.label, quantity=_fmt_qty(line.quantity), unit=_UNIT_LABELS.get(line.unit, line.unit),
                      unitPrice=_eur(line.unit_price), total=_eur(line.line_total), vat=_fmt_qty(_line_rate(q, line))+" %")
        color = stripe if i % 2 else "transparent"
        rows.append(f'<tr id="{marker}-{i}" style="background:{color}">{cells("td", values)}</tr>')
    return "".join(rows) + "</tbody></table>"


def _block(el, q, company, tpl, accent, marker, limit):
    from app.services.quote_pdf import _identity_lines, _totals_rows, blank_field

    kind = el["type"]
    if kind not in _DEFAULTS:
        return _custom(el)
    if kind == "logo":
        return _image(tpl.get("logoDataUrl"), "contain")
    if kind == "company_name":
        return f'<b style="font-size:1.778em">{escape(company.name)}</b>'
    if kind == "company_details":
        return '<div style="font-size:.833em">'+"<br>".join(_identity_lines(company))+"</div>" if tpl.get("showCompanyDetails", True) else ""
    if kind == "quote_label":
        return f'<div style="text-align:right;font-size:2.889em;line-height:1;font-weight:bold;color:{accent}">DEVIS</div>'
    if kind == "meta_block":
        parts = []
        if tpl.get("showReference", True):
            parts.append("Référence : "+escape(q.reference))
        if tpl.get("showDate", True) and q.created_at:
            parts.append(f"Date : {q.created_at:%d/%m/%Y}")
        return '<div style="text-align:right;line-height:1.45">'+"<br>".join(parts)+"</div>"
    if kind == "client_block":
        name = " ".join(filter(None, [q.customer_first_name, q.customer_last_name])) or "Client"
        bits = [escape(name)]
        if q.customer_email and tpl.get("showClientEmail", True):
            bits.append(escape(q.customer_email))
        return '<b>ADRESSÉ À</b><div style="font-size:1.11em;line-height:1.4">'+"<br>".join(bits)+"</div>"
    if kind == "table":
        more = "<b>Suite des prestations en page suivante</b>" if limit < len(q.lines) else ""
        return (_items(q, el, accent, 0, limit, marker) if limit or not q.lines else "") + more
    if kind == "totals_block":
        return f'<style>#{marker} .grand{{color:{accent}}}</style><table class="amounts">{_totals_rows(q, company)}</table>'
    if kind == "conditions":
        notes = q.notes or tpl.get("conditionsText")
        title = escape(tpl.get("conditionsTitle") or "Conditions").upper()
        return f'<b>{title}</b><div style="margin-top:4pt;white-space:pre-wrap">{escape(notes)}</div>' if notes else ""
    if kind == "signature":
        room = blank_field(marker.replace("page", "signature"), "position:absolute;left:8pt;right:8pt;top:3.6em;bottom:4pt;height:auto;border:0")
        return f'<div style="position:relative;height:100%;border:.7pt solid {_color(el.get("accent"), "#bbb")};padding:8pt;font-size:.89em"><b>BON POUR ACCORD</b><br>Date et signature du client{room}</div>'
    if kind == "legal_block" and tpl.get("showLegal", True):
        return """<div style="font-size:.76em"><b>MENTIONS LÉGALES</b><br>Devis reçu avant l'exécution des travaux, à retourner daté et signé avec la mention « Bon pour accord ».</div>"""
    if kind == "footer_text":
        return f'<div style="font-size:.89em"><span style="float:right">{escape(company.name)}</span>{escape(tpl.get("footerText") or "")}</div>'
    return ""


def render_canvas(quote, company, tpl, html, fetcher):
    """Mesure les lignes réellement composées avant de reporter les excédents."""
    from app.services.quote_pdf import (
        _CSS,
        _identity_lines,
        _legal_mentions,
        _retractation_form,
        blank_field,
    )

    layout = list(_layout(tpl))
    table = next(el for el in layout if el["type"] == "table")
    bottom = min([822] + [e["y"] for e in layout if e["type"] not in _DECOR
                          and e["y"] > table["y"] and e["x"] < table["x"] + table["w"]
                          and e["x"] + e["w"] > table["x"]])
    accent = _color(tpl.get("accentColor"), "#4f46e5")
    offers = {**alternatives(quote), "standard": quote} if quote.offers else {"standard": quote}
    limits = {key: len(q.lines) for key, q in offers.items()}
    background = _image(tpl.get("backgroundImageUrl"), "fill")
    annex = [f'<section class="details"><h1>{escape(company.name)} · Devis {escape(quote.reference)}</h1>',
             "<br>".join(_identity_lines(company))]
    for label, value in (
        ("Émis le", quote.created_at.strftime("%d/%m/%Y") if quote.created_at else None),
        ("Client", " ".join(filter(None, [quote.customer_first_name, quote.customer_last_name]))),
        ("Adresse", quote.customer_address), ("Téléphone", quote.customer_phone),
        ("Lieu d’exécution des travaux", quote.site_address or quote.customer_address),
        ("Date de début et durée des travaux", quote.execution_delay),
        ("Modalités de paiement", quote.payment_terms), ("Notes", quote.notes),
    ):
        if value:
            annex.append(f"<p><b>{label}</b> {escape(value)}</p>")
    if quote.offers:
        annex.append("<p>Choisissez une seule formule. Les montants ne se cumulent pas.</p>"
                     f"<p>Formule retenue : {blank_field('formule', 'width:240px')}</p>")
    annex.append(f'<div class="legal">{_legal_mentions(company, quote)}</div>')
    annex.append(_retractation_form(quote, company).replace(' style="page-break-before:always"', ' style="break-inside:avoid"'))
    annex.append("</section>")

    def compose():
        result = [f'<!doctype html><html lang="fr"><head><meta charset="utf-8"><style>{_CSS}{_CSS_CANVAS}</style></head><body>']
        for key in LABELS:
            if key not in offers:
                continue
            q = offers[key]
            marker = "page-" + key
            result.append(f'<section class="sheet" id="{marker}">{background}')
            if quote.offers:
                result.append(f'<b style="position:absolute;top:8pt;left:40pt;color:{accent}">Formule {LABELS[key]} · Montants non cumulables</b>')
            for el in layout:
                kind = el["type"]
                data = q if kind in ("table", "totals_block") else quote
                ink = _color(el.get("color"), "#666" if kind in ("company_details", "meta_block", "legal_block", "footer_text") else "#141414")
                highlight = _color(el.get("accent"), _color(el.get("color"), accent) if kind == "quote_label" else accent)
                body = _block(el, data, company, tpl, highlight, marker, limits[key])
                if not body:
                    continue
                z = 0 if kind in _DECOR else 1
                fill = _color(el.get("fill")) if kind in _DEFAULTS else "transparent"
                radius = _num(el.get("radius"), 0, 0, 595)
                opacity = _num(el.get("opacity"), 1, 0, 1)
                size = 9 * _num(el.get("textScale"), 1, .1, 5)
                style = (f'position:absolute;left:{el["x"]}pt;top:{el["y"]}pt;width:{el["w"]}pt;height:{el["h"]}pt;'
                         f'background:{fill};border-radius:{radius}pt;opacity:{opacity};z-index:{z};color:{ink};font-size:{size}pt')
                result.append(f'<div style="{style}">{body}</div>')
            result.append("</section>")
            if limits[key] < len(q.lines):
                size = 9 * _num(table.get("textScale"), 1, .1, 5)
                result.append(f'<section class="details" style="font-size:{size}pt"><h2>Devis {escape(quote.reference)} · Suite des prestations</h2>')
                if quote.offers:
                    result.append(f'<h3>Formule {LABELS[key]}</h3>')
                result.append(_items(q, table, accent, limits[key], None, "more-"+key))
                result.append("</section>")
        return html(string="".join(result + annex) + "</body></html>", url_fetcher=fetcher).render()

    doc = compose()
    changed = False
    for page in doc.pages:
        for key, q in offers.items():
            marker = "page-" + key
            if marker not in page.anchors:
                continue
            # Les ancres WeasyPrint sont en pixels CSS (96 ppp), le canevas en points (72 ppp).
            ends = [page.anchors.get(f"{marker}-{i}", (0, 0, 0, float("inf")))[3] * .75 for i in range(len(q.lines))]
            if ends and ends[-1] > bottom - 4:
                limits[key] = sum(y <= bottom - 20 for y in ends)
                changed = True
    return (compose() if changed else doc).write_pdf()
