from datetime import date, datetime

from sqlalchemy import BigInteger, String
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import CreatedMixin, IdMixin, fk_column


class PlatformEntry(IdMixin, CreatedMixin, Base):
    """Trésorerie de la plateforme en EUR, indépendante des factures des entreprises."""

    __tablename__ = "platform_entries"

    booked_on: Mapped[date] = mapped_column(index=True)
    kind: Mapped[str] = mapped_column(String(7))
    category: Mapped[str] = mapped_column(String(60))
    label: Mapped[str] = mapped_column(String(160))
    reference: Mapped[str] = mapped_column(String(100))
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    vat_cents: Mapped[int] = mapped_column(BigInteger)
    created_by: Mapped[int | None] = fk_column(
        "users.id", nullable=True, ondelete="SET NULL"
    )
    cancelled_at: Mapped[datetime | None]
    cancelled_by: Mapped[int | None] = fk_column(
        "users.id", nullable=True, ondelete="SET NULL"
    )
    company_id: Mapped[int | None] = fk_column(
        "companies.id", nullable=True, ondelete="SET NULL"
    )
    source: Mapped[str] = mapped_column(String(12), server_default="manual")
    external_key: Mapped[str | None] = mapped_column(String(160), unique=True)
    receipt: Mapped[str | None] = mapped_column(String(180))
    receipt_data: Mapped[bytes | None] = mapped_column(MEDIUMBLOB, deferred=True)


class CostRule(IdMixin, Base):
    __tablename__ = "platform_cost_rules"

    label: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(60))
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    vat_cents: Mapped[int] = mapped_column(BigInteger)
    company_id: Mapped[int | None] = fk_column(
        "companies.id", nullable=True, ondelete="SET NULL"
    )
    created_by: Mapped[int | None] = fk_column(
        "users.id", nullable=True, ondelete="SET NULL"
    )
    start: Mapped[date]
    end: Mapped[date | None]
    stopped: Mapped[bool] = mapped_column(default=False)


class FinanceSettings(Base):
    __tablename__ = "platform_finance_settings"

    id: Mapped[int] = mapped_column(primary_key=True)
    goal: Mapped[int] = mapped_column(BigInteger)
    opening: Mapped[int] = mapped_column(BigInteger)


class SubscriptionChange(IdMixin, Base):
    __tablename__ = "platform_subscription_changes"

    company_id: Mapped[int] = fk_column(
        "companies.id", nullable=False, ondelete="CASCADE"
    )
    observed_at: Mapped[datetime] = mapped_column(index=True)
    paying: Mapped[bool]
