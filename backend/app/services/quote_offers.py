"""Les variantes reprennent la TVA et la remise du devis standard."""

from decimal import Decimal

from fastapi import HTTPException

from app.models import Quote, QuoteLine
from app.schemas.quote import Offer, QuoteLineIn
from app.services.pricing_engine import LineInput, compute_quote

LABELS = {"economy": "Économique", "standard": "Standard", "premium": "Premium"}


def price_lines(quote: Quote, lines: list[QuoteLineIn]) -> None:
    result = compute_quote(
        [
            LineInput(
                line.label,
                line.unit,
                Decimal(str(line.unitPrice)),
                Decimal(str(line.quantity)),
                tax_rate=None
                if line.vatRate is None
                else Decimal(str(line.vatRate)) * 100,
            )
            for line in lines
        ],
        quote.tax_rate,
        discount_type=quote.discount_type,
        discount_value=quote.discount_value,
    )
    quote.subtotal = result.subtotal
    quote.total = result.total
    quote.lines = [
        QuoteLine(
            label=line.label,
            unit=line.unit,
            quantity=line.quantity,
            unit_price=line.unit_price,
            line_total=line.line_total,
            tax_rate=line.tax_rate,
            position=i,
        )
        for i, line in enumerate(result.lines)
    ]


def alternatives(quote: Quote) -> dict[str, Quote]:
    variants = {}
    for key, lines in (quote.offers or {}).items():
        variant = Quote(
            tax_rate=quote.tax_rate,
            discount_type=quote.discount_type,
            discount_value=quote.discount_value,
        )
        price_lines(variant, [QuoteLineIn.model_validate(line) for line in lines])
        variants[key] = variant
    return variants


def select_offer(quote: Quote, choice: Offer | None) -> None:
    if not quote.offers and choice is None:
        return
    if not quote.offers or not choice:
        raise HTTPException(422, "Choisissez une formule proposée sur ce devis.")
    if choice != "standard":
        price_lines(
            quote, [QuoteLineIn.model_validate(line) for line in quote.offers[choice]]
        )
    quote.selected_offer = choice
    # Le PDF envoyé conserve les trois offres. La facture reprend les lignes retenues.
    quote.offers = None
