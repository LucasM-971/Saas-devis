from sqlalchemy import String
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import CreatedMixin, IdMixin, fk_column


# Photo du chantier jointe par le prospect dans le chat. Supprimée avec la conversation
# (même durée de conservation, voir services/retention.py).
class ConversationPhoto(IdMixin, CreatedMixin, Base):
    __tablename__ = "conversation_photos"

    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
    conversation_id: Mapped[int] = fk_column(
        "conversations.id", nullable=False, ondelete="CASCADE"
    )
    content_type: Mapped[str] = mapped_column(String(30))
    size: Mapped[int]
    data: Mapped[bytes] = mapped_column(MEDIUMBLOB, deferred=True)
