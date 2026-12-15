from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import BigInteger, JSON, Enum, Numeric, String, Text, UniqueConstraint
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import IdMixin, TimestampMixin, fk_column

# deposit = acompte, final = solde / facture totale, credit = avoir sur une facture.
INVOICE_KINDS = ("deposit", "final", "credit")
# Une facture émise ne se supprime ni ne s'annule directement : on émet un avoir.
# "cancelled" = facture entièrement compensée par avoir (ou annulée avant les avoirs).
INVOICE_STATUSES = ("issued", "paid", "cancelled")


# Facture rattachée à un devis accepté : sert au suivi facturé / encaissé / reste à facturer.
class Invoice(IdMixin, TimestampMixin, Base):
    __tablename__ = "invoices"
    __table_args__ = (UniqueConstraint("company_id", "reference", name="uq_invoices_reference"),)

    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
    quote_id: Mapped[int | None] = fk_column("quotes.id", nullable=True, ondelete="SET NULL")
    # Avoir : facture qu'il corrige (montant positif, déduit de cette facture).
    credited_invoice_id: Mapped[int | None] = fk_column(
        "invoices.id", nullable=True, ondelete="SET NULL"
    )
    reference: Mapped[str] = mapped_column(String(40))
    # Copie du nom client : la facture reste lisible si le devis est supprimé.
    customer_name: Mapped[str | None] = mapped_column(String(200))
    # Facture sans devis (récurrente) : adresse du client reprise sur le PDF.
    customer_address: Mapped[str | None] = mapped_column(String(255))
    # Empreinte SHA-256 du lien et réservation du solde pour Checkout.
    payment_expires_at: Mapped[datetime | None]
    payment_revoked_at: Mapped[datetime | None]
    checkout_key: Mapped[str | None] = mapped_column(String(64))
    checkout_session_id: Mapped[str | None] = mapped_column(String(255))
    checkout_cents: Mapped[int | None] = mapped_column(BigInteger)
    checkout_created_at: Mapped[datetime | None]
    payment_token: Mapped[str | None] = mapped_column(String(64), unique=True)
    recurring_id: Mapped[int | None] = fk_column(
        "recurring_invoices.id", nullable=True, ondelete="SET NULL"
    )
    kind: Mapped[str] = mapped_column(Enum(*INVOICE_KINDS), default="final")
    status: Mapped[str] = mapped_column(Enum(*INVOICE_STATUSES), default="issued")
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))  # TTC
    issued_on: Mapped[date]
    due_on: Mapped[date | None]
    paid_on: Mapped[date | None]
    notes: Mapped[str | None] = mapped_column(Text)
    document_pdf: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)
    document_snapshot: Mapped[dict | None] = mapped_column(JSON)
    # Dernier envoi par e-mail au client (None : jamais envoyée).
    sent_at: Mapped[datetime | None]
    sent_to: Mapped[str | None] = mapped_column(String(255))
    # Relances automatiques déjà envoyées (voir services/invoice_reminders.py).
    reminder_count: Mapped[int] = mapped_column(default=0)
    last_reminder_at: Mapped[datetime | None]
    sender_id: Mapped[int | None] = mapped_column(BigInteger)
    sender_version: Mapped[int | None]
    created_by: Mapped[int | None] = fk_column("users.id", nullable=True, ondelete="SET NULL")
