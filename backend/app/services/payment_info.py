"""Moyens de paiement des factures, paramétrés par chaque entreprise.

L'entreprise choisit ce qu'elle accepte (virement, chèque, espèces, carte, lien en ligne)
et renseigne les coordonnées utiles ; elles sont reprises sur le PDF et dans l'e-mail.
"""

import re

from app.models import Company

PAYMENT_METHODS = {
    "virement": "Virement bancaire",
    "cheque": "Chèque",
    "especes": "Espèces",
    "carte": "Carte bancaire",
    "lien": "Paiement en ligne",
}


def parse_methods(raw: str | None) -> list[str]:
    return [m for m in (raw or "").split(",") if m in PAYMENT_METHODS]


def normalize_iban(value: str) -> str:
    return re.sub(r"\s+", "", value).upper()


def is_valid_iban(value: str) -> bool:
    iban = normalize_iban(value)
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{11,30}", iban):
        return False
    digits = "".join(str(int(c, 36)) for c in iban[4:] + iban[:4])
    return int(digits) % 97 == 1


def is_valid_bic(value: str) -> bool:
    return bool(re.fullmatch(r"[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?", value.strip().upper()))


def format_iban(iban: str) -> str:
    iban = normalize_iban(iban)
    return " ".join(iban[i : i + 4] for i in range(0, len(iban), 4))


def payment_lines(company: Company) -> list[str]:
    """Lignes en texte brut (à échapper par l'appelant) décrivant comment payer."""
    lines: list[str] = []
    for method in parse_methods(company.payment_methods):
        label = PAYMENT_METHODS[method]
        if method == "virement":
            details = []
            if company.bank_holder:
                details.append(f"titulaire {company.bank_holder}")
            if company.iban:
                details.append(f"IBAN {format_iban(company.iban)}")
            if company.bic:
                details.append(f"BIC {company.bic}")
            lines.append(label + (" — " + ", ".join(details) if details else ""))
        elif method == "cheque":
            payee = company.check_payable_to or company.name
            lines.append(f"{label} à l'ordre de {payee}")
        elif method == "lien":
            if company.payment_link_url:
                lines.append(f"{label} : {company.payment_link_url}")
        else:
            lines.append(label)
    if company.payment_instructions:
        lines.append(company.payment_instructions)
    return lines


def online_payment_url(company: Company) -> str | None:
    if "lien" in parse_methods(company.payment_methods):
        return company.payment_link_url
    return None
