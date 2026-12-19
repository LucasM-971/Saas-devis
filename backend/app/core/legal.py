"""Règles légales partagées : version des CGU et mentions obligatoires d'un devis."""

from app.models import Company

# À incrémenter à chaque modification des CGU/CGV (et de dashboard/src/pages/legal).
TERMS_VERSION = "2026-12-18"

def missing_quote_mentions(company: Company) -> list[str]:
    """Vérifie l’identité et les informations décennales lorsqu’elles sont déclarées."""
    required = [("name", "nom de l'entreprise"), ("address", "adresse de l'entreprise"),
                ("siret", "SIREN ou SIRET")]
    if company.insurance_name or company.insurance_coverage:
        required.extend([
            ("insurance_name", "assureur décennal"),
            ("insurance_coverage", "couverture géographique de l'assurance"),
        ])
    return [label for attr, label in required if not (getattr(company, attr) or "").strip()]
