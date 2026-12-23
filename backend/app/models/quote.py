from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CHAR,
    JSON,
    BigInteger,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.mysql import BIGINT, MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base
from app.models.base import UNITS, IdMixin, TimestampMixin, fk_column

QUOTE_STATUSES = ("draft", "pending", "validated", "sent", "accepted", "rejected", "expired")
# Résultat du dernier envoi ; "none" = jamais tenté
EMAIL_STATUSES = ("none", "sent", "failed")


class Quote(IdMixin, TimestampMixin, Base):
    __tablename__ = "quotes"
    __table_args__ = (
        UniqueConstraint("company_id", "reference", name="uq_quotes_reference"),
        Index("ix_quotes_reminders", "status", "sent_at"),
    )

    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
    conversation_id: Mapped[int | None] = fk_column(
        "conversations.id", nullable=True, ondelete="SET NULL"
    )
    service_id: Mapped[int | None] = fk_column("services.id", nullable=True, ondelete="SET NULL")
    reference: Mapped[str] = mapped_column(String(40))
    customer_first_name: Mapped[str | None] = mapped_column(String(100))
    customer_last_name: Mapped[str | None] = mapped_column(String(100))
    customer_email: Mapped[str | None] = mapped_column(String(255))
    customer_phone: Mapped[str | None] = mapped_column(String(30))
    # Mentions de l'arrêté du 24/01/2017 : adresses, validité, délais, paiement.
    customer_address: Mapped[str | None] = mapped_column(String(255))
    site_address: Mapped[str | None] = mapped_column(String(255))
    valid_until: Mapped[date | None]
    execution_delay: Mapped[str | None] = mapped_column(String(160))
    payment_terms: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(Enum(*QUOTE_STATUSES), default="draft")
    materials_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    labor_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    offers: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    selected_offer: Mapped[str | None] = mapped_column(String(12))
    subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    # Remise globale : pourcentage ou montant en euros (null = pas de remise).
    discount_type: Mapped[str | None] = mapped_column(Enum("percent", "amount"))
    discount_value: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    tax_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=20)
    total: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=0)
    currency: Mapped[str] = mapped_column(CHAR(3), default="EUR")
    notes: Mapped[str | None] = mapped_column(Text)
    # FK cyclique vers quote_versions : use_alter crée la contrainte après les deux tables.
    current_version_id: Mapped[int | None] = mapped_column(
        BIGINT(unsigned=True),
        ForeignKey(
            "quote_versions.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_quotes_current_version",
        ),
        nullable=True,
    )
    created_by: Mapped[int | None] = fk_column("users.id", nullable=True, ondelete="SET NULL")
    validated_by: Mapped[int | None] = fk_column("users.id", nullable=True, ondelete="SET NULL")
    sender_id: Mapped[int | None] = mapped_column(BigInteger)
    sender_version: Mapped[int | None]
    reply_address: Mapped[str | None] = mapped_column(String(255), unique=True)
    email_reply_count: Mapped[int] = mapped_column(default=0)
    reminder_to: Mapped[str | None] = mapped_column(String(255))
    reminder_count: Mapped[int] = mapped_column(default=0)
    last_reminder_at: Mapped[datetime | None]
    sent_at: Mapped[datetime | None]
    # Retouché par l'artisan : protégé du chat
    artisan_edited: Mapped[bool] = mapped_column(default=False)
    email_status: Mapped[str] = mapped_column(Enum(*EMAIL_STATUSES), default="none")
    # Version présentée au client, même après sa décision.
    sent_pdf: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)
    accepted_pdf: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)
    # Compatibilité de schéma avec l'image précédente, désormais laissée vide.
    public_token: Mapped[str | None] = mapped_column(String(64), unique=True, deferred=True)
    public_token_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    public_token_expires_at: Mapped[datetime | None]
    # Ancien code d'accès : même compatibilité de schéma, laissé vide.
    public_decision_hash: Mapped[str | None] = mapped_column(String(64))
    public_decision_expires_at: Mapped[datetime | None]
    # Réponse du client (acceptation / refus) via le lien public.
    customer_decision_at: Mapped[datetime | None]
    customer_decision_ip: Mapped[str | None] = mapped_column(String(45))
    customer_decision_user_agent: Mapped[str | None] = mapped_column(String(255))
    customer_rejection_reason: Mapped[str | None] = mapped_column(Text)

    lines: Mapped[list["QuoteLine"]] = relationship(
        cascade="all, delete-orphan", lazy="selectin", order_by="QuoteLine.position"
    )


# Lignes de devis : prix et libellé figés (snapshot) à la génération.
class QuoteLine(IdMixin, Base):
    __tablename__ = "quote_lines"

    quote_id: Mapped[int] = fk_column("quotes.id", nullable=False, ondelete="CASCADE")
    price_item_id: Mapped[int | None] = fk_column(
        "price_items.id", nullable=True, ondelete="SET NULL"
    )
    label: Mapped[str] = mapped_column(String(200))
    unit: Mapped[str] = mapped_column(Enum(*UNITS), default="unit")
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), default=1)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    # Taux de TVA de la ligne en % (NULL = taux du devis).
    tax_rate: Mapped[Decimal | None] = mapped_column(Numeric(5, 2))
    position: Mapped[int] = mapped_column(Integer, default=0)


class QuoteInbox(Base):
    __tablename__ = "quote_inbox"
    id: Mapped[int] = mapped_column(primary_key=True)
    domain: Mapped[str] = mapped_column(String(190))
    checked_at: Mapped[datetime]


class QuoteReply(IdMixin, Base):
    __tablename__ = "quote_replies"
    __table_args__ = (
        Index("ix_quote_thread", "quote_id", "received_at"),
        Index("ix_reply_notifications", "quote_id", "kind", "id"),
    )
    quote_id: Mapped[int] = fk_column("quotes.id", nullable=False, ondelete="CASCADE")
    kind: Mapped[str] = mapped_column(String(12), default="client", server_default="client")
    message_id: Mapped[str | None] = mapped_column(String(500))
    provider_id: Mapped[str] = mapped_column(String(64), unique=True)
    sender: Mapped[str] = mapped_column(String(255))
    subject: Mapped[str] = mapped_column(String(500))
    body: Mapped[str] = mapped_column(Text)
    received_at: Mapped[datetime]


class QuoteReplyRead(Base):
    __tablename__ = "quote_reply_reads"

    membership_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True), ForeignKey("memberships.id", ondelete="CASCADE"), primary_key=True
    )
    quote_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True), ForeignKey("quotes.id", ondelete="CASCADE"), primary_key=True
    )
    last_reply_id: Mapped[int] = mapped_column(BIGINT(unsigned=True))


class PushDevice(Base):
    __tablename__ = "push_devices"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = fk_column("users.id", nullable=False, ondelete="CASCADE")
    subscription: Mapped[str] = mapped_column(Text)


class InboundEvent(Base):
    __tablename__ = "inbound_events"
    id: Mapped[str] = mapped_column(String(36),primary_key=True)
