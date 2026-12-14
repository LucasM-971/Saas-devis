from datetime import date
from decimal import Decimal

from sqlalchemy import Enum, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import IdMixin, TimestampMixin, fk_column

PAYMENT_METHODS = ("transfer", "check", "cash", "card", "other")


# Encaissement (total ou partiel) d'une facture. La facture passe en "paid" quand
# encaissements + avoirs couvrent son montant.
class InvoicePayment(IdMixin, TimestampMixin, Base):
    __tablename__ = "invoice_payments"

    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
    invoice_id: Mapped[int] = fk_column("invoices.id", nullable=False, ondelete="CASCADE")
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # TTC, > 0
    paid_on: Mapped[date]
    method: Mapped[str] = mapped_column(Enum(*PAYMENT_METHODS), default="transfer")
    note: Mapped[str | None] = mapped_column(String(255))
    # Paiement par carte en ligne : PaymentIntent Stripe (sur le compte Connect).
    stripe_payment_intent: Mapped[str | None] = mapped_column(String(255), unique=True)
    created_by: Mapped[int | None] = fk_column("users.id", nullable=True, ondelete="SET NULL")
