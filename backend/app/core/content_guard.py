"""Garde-fous sur le texte libre envoyé aux clients sous la marque Quottra (anti-phishing)."""

import re

_URL_RE = re.compile(
    r"(?i)(?:\b(?:https?|ftp)://|\bwww\.|"
    r"\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\."
    r"(?:com|fr|net|org|io|co|info|biz|xyz|link|app|site|online|me|ly|eu|be|ch|ru|top|click|shop)\b)"
)
_BRAND_RE = re.compile(r"(?i)q\W*u\W*o\W*t\W*t\W*r\W*a")

URL_MESSAGE = "Les liens ne sont pas autorisés dans ce champ."
BRAND_MESSAGE = "Le nom ne peut pas contenir « Quottra »."


def contains_url(value: str | None) -> bool:
    return bool(value and _URL_RE.search(value))


def contains_brand(value: str | None) -> bool:
    return bool(value and _BRAND_RE.search(value))


def check_no_url(value: str | None) -> str | None:
    if contains_url(value):
        raise ValueError(URL_MESSAGE)
    return value


def check_company_name(value: str | None) -> str | None:
    if contains_brand(value):
        raise ValueError(BRAND_MESSAGE)
    return value
