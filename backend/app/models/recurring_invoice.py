from datetime import date
from decimal import Decimal

from sqlalchemy import BigInteger, Enum, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import IdMixin, TimestampMixin, fk_column

RECURRING_FREQUENCIES = ("monthly", "quarterly", "yearly")


# Modèle de facture émise automatiquement à intervalle régulier (contrat d'entretien,
# abonnement…). Voir services/recurring_invoices.py et scripts/factures_recurrentes.py.
class RecurringInvoice(IdMixin, TimestampMixin, Base):
    __tablename__ = "recurring_invoices"

    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
    label: Mapped[str] = mapped_column(String(200))  # désignation de la prestation
    customer_name: Mapped[str] = mapped_column(String(200))
    customer_email: Mapped[str | None] = mapped_column(String(255))
    customer_address: Mapped[str | None] = mapped_column(String(255))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # TTC par échéance
    frequency: Mapped[str] = mapped_column(Enum(*RECURRING_FREQUENCIES), default="monthly")
    next_on: Mapped[date]  # date d'émission de la prochaine facture
    end_on: Mapped[date | None]  # dernière émission possible (None : sans fin)
    due_days: Mapped[int] = mapped_column(default=30)  # échéance = émission + due_days
    auto_send: Mapped[bool] = mapped_column(default=False)  # envoi par e-mail à l'émission
    active: Mapped[bool] = mapped_column(default=True)
    notes: Mapped[str | None] = mapped_column(Text)
    sender_id: Mapped[int | None] = mapped_column(BigInteger)
    sender_version: Mapped[int | None]
    created_by: Mapped[int | None] = fk_column("users.id", nullable=True, ondelete="SET NULL")
