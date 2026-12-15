from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.mysql import BIGINT
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import fk_column


class DocumentGrant(Base):
    __tablename__ = "document_grants"

    membership_id: Mapped[int] = mapped_column(BIGINT(unsigned=True), ForeignKey("memberships.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    document_id: Mapped[int] = mapped_column(BIGINT(unsigned=True), primary_key=True)
    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
