"""Règles légales partagées : version des CGU et mentions obligatoires d'un devis."""

from app.models import Company

# À incrémenter à chaque modification des CGU/CGV (et de dashboard/src/pages/legal).
TERMS_VERSION = "2026-12-02"

# Mentions sans lesquelles un devis du bâtiment ne peut pas partir
# (arrêté du 24/01/2017, C. assur. L243-2, C. conso L111-1 et L616-1).
_REQUIRED_FOR_QUOTE: list[tuple[str, str]] = [
    ("address", "adresse de l'entreprise"),
    ("siret", "SIRET"),
    ("insurance_name", "assureur décennal"),
    ("insurance_contract", "n° de contrat d'assurance décennale"),
    ("insurance_coverage", "couverture géographique de l'assurance"),
    ("mediator_name", "médiateur de la consommation"),
]


def missing_quote_mentions(company: Company) -> list[str]:
    """Libellés des mentions obligatoires absentes (liste vide = devis envoyable)."""
    return [label for attr, label in _REQUIRED_FOR_QUOTE if not (getattr(company, attr) or "").strip()]
