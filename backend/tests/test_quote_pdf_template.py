"""Le PDF envoyé au client reprend le modèle Premium (logo, couleur, fond, pied de page)."""

import base64
import io

import pytest

import app.api.v1.quotes as quotes_api
from app.services.quote_pdf import render_quote_html, render_quote_pdf
from tests.conftest import register
from tests.test_quote_pdf import _company, _quote

# PNG 1×1 transparent
PNG = "data:image/png;base64," + base64.b64encode(
    bytes.fromhex(
        "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
        "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
    )
).decode()

TEMPLATE = {
    "accentColor": "#ea580c",
    "logoDataUrl": PNG,
    "logoPosition": "right",
    "showClientEmail": False,
    "footerText": "Devis valable 30 jours <b>ferme</b>",
}


def test_modele_applique_au_html():
    html = render_quote_html(_quote(), _company(), TEMPLATE)
    assert "color: #ea580c" in html
    assert f'src="{PNG}"' in html
    assert "Devis valable 30 jours &lt;b&gt;ferme&lt;/b&gt;" in html
    # E-mail du client masqué par le modèle ; mentions obligatoires conservées.
    assert "alice@example.fr" not in html
    assert "Formulaire de rétractation" in html


def test_images_externes_ou_svg_refusees():
    for logo in (
        "http://169.254.169.254/latest/meta-data",
        "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
        "data:image/png;base64,AAA') ; background: url('http://evil",
    ):
        html = render_quote_html(_quote(), _company(), {"logoDataUrl": logo, "backgroundImageUrl": logo})
        assert "<img" not in html
        assert "evil" not in html and "169.254" not in html and "svg" not in html


def test_couleur_invalide_ignoree():
    html = render_quote_html(_quote(), _company(), {"accentColor": "red; } body { display:none"})
    assert "display:none" not in html


def test_pdf_avec_logo():
    pytest.importorskip("weasyprint", reason="WeasyPrint absent (deps système pango/cairo)")
    pypdf = pytest.importorskip("pypdf")
    template = {**TEMPLATE, "backgroundImageUrl": PNG}
    pdf = render_quote_pdf(_quote(), _company(siret="123"), template)
    assert pdf.startswith(b"%PDF")
    assert len(pypdf.PdfReader(io.BytesIO(pdf)).pages[0].images) >= 1


BODY = {
    "clientName": "Alice Martin",
    "clientEmail": "alice@example.fr",
    "clientAddress": "3 rue des Lilas, 69001 Lyon",
    "vatRate": 0.2,
    "lines": [{"label": "Peinture murs", "quantity": 24, "unitPrice": 45, "unit": "m2"}],
}


def _envoyer(client, headers, monkeypatch) -> dict:
    captured: dict = {}

    def fake_pdf(quote, company, template=None):
        captured["template"] = template
        return b"%PDF-1.4 fake"

    def fake_mail(quote, company, pdf, **kwargs):
        captured.update(kwargs)

    monkeypatch.setattr(quotes_api, "render_quote_pdf", fake_pdf)
    monkeypatch.setattr(quotes_api, "send_quote_email", fake_mail)
    quote_id = client.post("/api/v1/quotes", json=BODY, headers=headers).json()["id"]
    r = client.patch(f"/api/v1/quotes/{quote_id}/status", json={"status": "pret"}, headers=headers)
    assert r.status_code == 200
    r = client.post(f"/api/v1/quotes/{quote_id}/send", headers=headers)
    assert r.status_code == 200, r.text
    return captured


def test_envoi_premium_utilise_le_modele_et_reply_to(client, monkeypatch):
    headers = register(client)
    assert client.post("/api/v1/billing/plan", json={"plan": "premium"}, headers=headers).status_code == 200
    r = client.patch("/api/v1/quote-templates", json={"accentColor": "#ea580c"}, headers=headers)
    assert r.status_code == 200, r.text

    captured = _envoyer(client, headers, monkeypatch)
    assert captured["template"]["accentColor"] == "#ea580c"
    # Sans e-mail de contact renseigné, les réponses vont à l'artisan qui envoie.
    assert captured["reply_to"] == "alice@acme.fr"


def test_envoi_gratuit_sans_modele(client, monkeypatch):
    headers = register(client)
    captured = _envoyer(client, headers, monkeypatch)
    assert captured["template"] is None


def test_modele_trop_lourd_refuse(client):
    headers = register(client)
    client.post("/api/v1/billing/plan", json={"plan": "premium"}, headers=headers)
    r = client.patch(
        "/api/v1/quote-templates", json={"footerText": "x" * 501}, headers=headers
    )
    assert r.status_code == 422
