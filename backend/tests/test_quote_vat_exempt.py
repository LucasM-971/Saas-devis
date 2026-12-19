"""Franchise en base de TVA : un devis ne porte jamais de TVA, quel que soit le payload."""

from decimal import Decimal

from app.api.v1.quotes import _apply_computation
from app.models import Company, Quote
from app.schemas.quote import QuoteCreate


def _payload():
    return QuoteCreate(
        clientName="Julien Robert",
        vatRate=0.1,
        lines=[
            {"label": "Peinture murs", "quantity": 55, "unitPrice": 28, "unit": "m2"},
            {"label": "Peinture plafond", "quantity": 25, "unitPrice": 32, "unit": "m2", "vatRate": 0.2},
        ],
    )


def test_franchise_impose_tva_nulle():
    quote = Quote()
    _apply_computation(quote, _payload(), Company(vat_exempt=True))
    assert quote.tax_rate == 0
    assert quote.subtotal == Decimal("2340") and quote.total == Decimal("2340")
    assert all(not line.tax_rate for line in quote.lines)


def test_sans_franchise_tva_du_payload_appliquee():
    quote = Quote()
    _apply_computation(quote, _payload(), Company(vat_exempt=False))
    assert quote.total > quote.subtotal
