from datetime import date

from sqlalchemy import BigInteger, ForeignKey, String
from sqlalchemy.dialects.mysql import BIGINT
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class AIPlanPolicy(Base):
    __tablename__ = "platform_ai_policies"
    plan: Mapped[str] = mapped_column(String(24), primary_key=True)
    budget_cents: Mapped[int | None]
    token_limit: Mapped[int | None] = mapped_column(BigInteger)
    warn_percent: Mapped[int]
    block: Mapped[bool]
    margin_alerts: Mapped[bool]


class AIRecipient(Base):
    __tablename__ = "platform_ai_recipients"
    user_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    email: Mapped[str] = mapped_column(String(255))


class AIDelivery(Base):
    __tablename__ = "platform_ai_deliveries"
    user_id: Mapped[int] = mapped_column(
        BIGINT(unsigned=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    month: Mapped[date] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    reason: Mapped[str] = mapped_column(String(40), primary_key=True)
