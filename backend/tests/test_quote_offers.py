from datetime import datetime
from io import BytesIO

import pytest

from app.models import Company, Quote
from app.services.quote_pdf import (
    render_quote_acceptance_pdf,
    render_quote_html,
    render_quote_pdf,
)
from tests.test_public_quotes import BASE, CUSTOMER, _envoyer
from tests.test_quote_send import BODY

OPTIONS = {
    "materialsCost": 123.45,
    "laborCost": 67.89,
    "discountType": "percent",
    "discountValue": 10,
    "economyLines": [{"label": "Simple", "unitPrice": 500, "quantity": 1}],
    "premiumLines": [
        {"label": "Finition", "unitPrice": 800, "quantity": 2, "vatRate": 0.1}
    ],
}


@pytest.mark.parametrize(
    "choice, total", [("economy", 540), ("standard", 1166.4), ("premium", 1584)]
)
def test_choose_offer(client, monkeypatch, db_sessionmaker, choice, total):
    for key, value in OPTIONS.items():
        monkeypatch.setitem(BODY, key, value)
    headers, quote_id, proof = _envoyer(client, monkeypatch)
    view = client.post(f"{BASE}/view", json=proof).json()
    assert view["offers"]["premium"]["total"] == 1584
    assert "materialsCost" not in view and "laborCost" not in view
    payload = {**proof, "agreed": True, "customer": CUSTOMER}
    assert client.post(f"{BASE}/accept", json=payload).status_code == 422
    response = client.post(
        f"{BASE}/accept", json={**payload, "selectedOffer": choice, "total": 1}
    )
    assert response.json()["total"] == total
    saved = client.get("/api/v1/quotes", headers=headers).json()[0]
    assert saved["selectedOffer"] == choice
    assert saved["materialsCost"] == 123.45 and saved["laborCost"] == 67.89
    assert saved["economyLines"] is None
    with db_sessionmaker() as db:
        quote = db.get(Quote, quote_id)
        assert float(quote.total) == total
        assert (
            quote.lines[0].label
            == (view if choice == "standard" else view["offers"][choice])["lines"][0][
                "label"
            ]
        )


def test_private_costs_and_pdf(client, monkeypatch, db_sessionmaker):
    for key, value in OPTIONS.items():
        monkeypatch.setitem(BODY, key, value)
    headers, quote_id, _ = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        quote = db.get(Quote, quote_id)
        company = db.get(Company, quote.company_id)
        html = render_quote_html(quote, company)
        assert all(
            label in html
            for label in ("Économique", "Standard", "Premium", "Finition", "Simple")
        )
        assert "123,45" not in html and "67,89" not in html
        pytest.importorskip("weasyprint")
        from pypdf import PdfReader

        quote.sent_pdf = render_quote_pdf(quote, company)
        quote.selected_offer = "premium"
        quote.customer_decision_at = datetime.now()
        pdf = render_quote_acceptance_pdf(quote)
        assert "Premium" in PdfReader(BytesIO(pdf)).pages[-1].extract_text()
    url = f"/api/v1/quotes/{quote_id}/status"
    assert (
        client.patch(url, headers=headers, json={"status": "accepte"}).status_code
        == 422
    )
    result = client.patch(
        url, headers=headers, json={"status": "accepte", "selectedOffer": "economy"}
    )
    assert result.json()["lines"][0]["label"] == "Simple"
