"""Pénalités de retard d'une facture (C. com. L441-10 et D441-5).

Intérêts : reste dû × (taux BCE + 10 points) × jours de retard / 365.
Indemnité forfaitaire de recouvrement : 40 €, due par un client professionnel seulement ;
elle est donc annoncée sous condition, jamais ajoutée d'office.
"""

from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from app.config import settings

RECOVERY_FEE = Decimal("40.00")
PENALTY_MARGIN = Decimal(10)


@dataclass(frozen=True)
class LatePenalty:
    days: int
    rate: Decimal  # en %, annuel
    interest: Decimal
    recovery_fee: Decimal


def penalty_rate() -> Decimal:
    return Decimal(str(settings.ecb_refi_rate)) + PENALTY_MARGIN


def late_penalty(amount_due: Decimal, due_on: date | None, today: date | None = None) -> LatePenalty | None:
    """None si rien n'est dû ou si la facture n'est pas en retard."""
    today = today or date.today()
    if due_on is None or amount_due <= 0 or today <= due_on:
        return None
    days = (today - due_on).days
    rate = penalty_rate()
    interest = (Decimal(amount_due) * rate / 100 * days / 365).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return LatePenalty(days=days, rate=rate, interest=interest, recovery_fee=RECOVERY_FEE)
