from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import BigInteger, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import IdMixin


class ExchangeRate(Base):
    __tablename__ = "platform_usd_rates"
    day: Mapped[date] = mapped_column(primary_key=True)
    usd_per_euro: Mapped[Decimal] = mapped_column(Numeric(12, 6))


class AIUsage(IdMixin, Base):
    __tablename__ = "platform_ai_usage"
    __table_args__ = (
        Index("ix_ai_usage_period", "recorded_at", "company_id"),
        Index("ix_ai_usage_company_month", "company_id", "recorded_at"),
    )

    # La transaction métier peut verrouiller l’entreprise. La mesure indépendante
    # ne doit ni attendre ce verrou ni être annulée avec une génération invalide.
    company_id: Mapped[int] = mapped_column(BigInteger)
    recorded_at: Mapped[datetime]
    feature: Mapped[str] = mapped_column(String(60))
    provider: Mapped[str] = mapped_column(String(24))
    model: Mapped[str] = mapped_column(String(160))
    measured: Mapped[bool]
    input_tokens: Mapped[int]
    output_tokens: Mapped[int]
    cache_read: Mapped[int]
    cache_write: Mapped[int]
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(20, 12))
    cost_eur: Mapped[Decimal | None] = mapped_column(Numeric(20, 12))
    fx_day: Mapped[date | None]
