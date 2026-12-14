from datetime import datetime

from sqlalchemy import CHAR, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import CreatedMixin, IdMixin, fk_column


# Code à usage unique envoyé par e-mail (A2F) : connexion ou activation de l'A2F.
class LoginChallenge(IdMixin, CreatedMixin, Base):
    __tablename__ = "login_challenges"

    user_id: Mapped[int] = fk_column("users.id", nullable=False, ondelete="CASCADE")
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True)
    code_hash: Mapped[str] = mapped_column(CHAR(64))
    purpose: Mapped[str] = mapped_column(String(20))
    attempts: Mapped[int] = mapped_column(default=0, server_default="0")
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    # Changement d'adresse : nouvelle adresse à laquelle le code a été envoyé.
    new_email: Mapped[str | None] = mapped_column(String(255))
