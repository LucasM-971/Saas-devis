"""Programme bêta (amovible) : code d'accès Pro 7 jours + formulaire de retour.

Pour retirer la fonctionnalité : voir docs/beta-programme.md.
"""

from datetime import datetime

from sqlalchemy import String, Text, UniqueConstraint
from sqlalchemy.dialects.mysql import TINYINT
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import CreatedMixin, IdMixin, fk_column


class BetaAccess(IdMixin, CreatedMixin, Base):
    __tablename__ = "beta_access"
    __table_args__ = (UniqueConstraint("company_id", name="uq_beta_access_company"),)

    # Un seul passage par entreprise : code utilisé ou étape passée.
    company_id: Mapped[int] = fk_column("companies.id", nullable=False, ondelete="CASCADE")
    user_id: Mapped[int | None] = fk_column("users.id", nullable=True, ondelete="SET NULL")
    code: Mapped[str | None] = mapped_column(String(64))  # null = « je n'ai pas de code »
    activated_at: Mapped[datetime | None] = mapped_column()
    ends_at: Mapped[datetime | None] = mapped_column()
    previous_plan: Mapped[str | None] = mapped_column(String(20))
    # Formulaire de retour, demandé à la fin des 7 jours.
    feedback_at: Mapped[datetime | None] = mapped_column()
    rating: Mapped[int | None] = mapped_column(TINYINT(unsigned=True))
    liked: Mapped[str | None] = mapped_column(Text)
    bugs: Mapped[str | None] = mapped_column(Text)
    wishes: Mapped[str | None] = mapped_column(Text)
