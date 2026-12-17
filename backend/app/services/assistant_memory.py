"""Interprétation locale des questions. Aucun texte libre ne quitte Quottra."""

import re
import unicodedata
from typing import Literal

from pydantic import BaseModel, Field

LABELS = {
    "draft": "Brouillon",
    "pending": "En attente",
    "validated": "Validé",
    "sent": "Envoyé",
    "accepted": "Accepté",
    "rejected": "Refusé",
    "expired": "Expiré",
}
STATUS_WORDS = {
    "draft": r"brouillons?",
    "pending": r"en attente",
    "validated": r"valides?|prets?",
    "sent": r"envoyes?|transmis|sans reponse",
    "accepted": r"acceptes?|signes?",
    "rejected": r"refuses?|rejetes?",
    "expired": r"expires?|perimes?",
}


class Filters(BaseModel):
    status: Literal[
        "all",
        "draft",
        "pending",
        "validated",
        "sent",
        "accepted",
        "rejected",
        "expired",
        "unsupported",
    ] = "all"
    minimum: int = Field(default=0, ge=0, le=9999999999)
    maximum: int | None = Field(default=None, ge=0, le=9999999999)
    days: int = Field(default=0, ge=0, le=36500)
    unanswered: bool = False
    reminder: bool = False
    quote_id: int | None = None
    reference: str | None = None


def local(
    message: str, previous: Filters | None = None, rows: list | None = None
) -> Filters:
    text = (
        unicodedata.normalize("NFKD", message.casefold())
        .encode("ascii", "ignore")
        .decode()
    )
    text = " ".join(text.split())
    reset = re.search(
        r"\b(tous (?:mes |les )?devis|sans filtre|recommence|repartons|nouvelle recherche)\b",
        text,
    )
    status = next(
        (
            key
            for key, pattern in STATUS_WORDS.items()
            if re.search(rf"\b(?:{pattern})\b", text)
        ),
        None,
    )
    reference = re.search(r"\bdev-\d+(?:-\d+)?\b", text)
    reminder = bool(re.search(r"\brelanc\w*", text))
    unanswered = "sans reponse" in text
    days = re.search(r"\b(\d+)\s*(jours?|semaines?|j)\b", text)
    amount = re.search(
        r"(plus de|au.dessus de|superieurs? a|moins de|inferieurs? a|sous|[<>])\s*(\d+(?: \d{3})*)\b(?!\s*(?:jours?|semaines?|j)\b)",
        text,
    )
    clear_amount = bool(
        re.search(
            r"sans (?:seuil|montant|minimum|limite de prix)|tous (?:les )?montants",
            text,
        )
    )
    clear_days = "sans delai" in text
    index = re.search(
        r"\b(?:le |la |du |au )(premier|deuxieme|second|troisieme|dernier|[1-9]|10)\b",
        text,
    )
    unsupported = Filters(status="unsupported")
    if (
        re.search(
            r"\b(supprim\w*|modifi\w*|envoie|annul\w*|factures?|clients?|paiements?)\b",
            text,
        )
        and not reminder
    ):
        return unsupported
    if not any(
        (
            status,
            reminder,
            days,
            amount,
            reset,
            clear_amount,
            clear_days,
            index,
            reference,
            "devis" in text,
            previous
            and re.search(
                r"\b(total|combien|lesquels|montant|ceux|actualise|memes)\b", text
            ),
        )
    ):
        return unsupported
    # Une demande complète remplace la recherche. Un complément affine les filtres.
    follow = re.match(
        r"(et |mais |puis |parmi |seulement |uniquement |dont |maintenant |pour ceux|sur ces)",
        text,
    )
    fresh = reset or (
        "devis" in text
        and not follow
        and not re.search(r"\b(ces|memes|ce) devis\b", text)
        and not index
        and not reminder
    )
    f = previous.model_copy() if previous and not fresh else Filters()
    if reference:
        f = Filters(reference=reference[0].upper())
    if index:
        if not rows:
            return unsupported
        word = index[1]
        position = (
            int(word)
            if word.isdigit()
            else {
                "premier": 1,
                "deuxieme": 2,
                "second": 2,
                "troisieme": 3,
                "dernier": len(rows),
            }[word]
        )
        if position > len(rows):
            return unsupported
        f.quote_id = int(rows[position - 1]["id"])
    if status:
        f.status = status
        if status != "sent":
            f.days, f.reminder, f.unanswered = 0, False, False
    if clear_amount:
        f.minimum, f.maximum = 0, None
    if amount:
        value = int(amount[2].replace(" ", ""))
        upper = amount[1].startswith(("moins", "inferieur", "sous", "<"))
        if upper:
            f.maximum = value
            if not text.startswith("et "):
                f.minimum = 0
        else:
            f.minimum = value
            if not text.startswith("et "):
                f.maximum = None
    if clear_days:
        f.days = 0
    if days:
        f.days = int(days[1]) * (7 if days[2].startswith("semaine") else 1)
    if reminder or unanswered or days:
        f.status, f.unanswered = "sent", True
    if reminder:
        f.reminder = True
    return Filters.model_validate(f.model_dump())
