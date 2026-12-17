from sqlalchemy import Index, Text
from sqlalchemy.dialects.mysql import MEDIUMTEXT
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import CreatedMixin, IdMixin, TimestampMixin, fk_column


class AssistantThread(IdMixin, TimestampMixin, Base):
    __tablename__ = "assistant_threads"
    __table_args__ = (Index("ix_assistant_history", "membership_id", "updated_at"),)

    membership_id: Mapped[int] = fk_column("memberships.id", nullable=False, ondelete="CASCADE")
    title: Mapped[str] = mapped_column(Text)


class AssistantTurn(IdMixin, CreatedMixin, Base):
    __tablename__ = "assistant_turns"
    __table_args__ = (Index("ix_assistant_turns", "thread_id", "id"),)

    thread_id: Mapped[int] = fk_column("assistant_threads.id", nullable=False, ondelete="CASCADE")
    payload: Mapped[str] = mapped_column(MEDIUMTEXT)
