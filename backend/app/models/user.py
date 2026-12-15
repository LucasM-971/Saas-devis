from datetime import datetime
from typing import Any

from sqlalchemy import JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.base import IdMixin, TimestampMixin


# Pas de company_id : la relation user↔entreprise passe par memberships.
class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"

    recovery_version: Mapped[int] = mapped_column(server_default="1")
    email: Mapped[str] = mapped_column(String(255), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    first_name: Mapped[str | None] = mapped_column(String(100))
    last_name: Mapped[str | None] = mapped_column(String(100))
    email_verified_at: Mapped[datetime | None]
    # Préférences d'e-mails de notification (null = valeurs par défaut).
    notification_prefs: Mapped[Any | None] = mapped_column(JSON)
    is_active: Mapped[bool] = mapped_column(default=True)
    # Preuve de l'acceptation des CGU/CGV (RGPD art. 7.1, C. civ. 1119).
    terms_version: Mapped[str | None] = mapped_column(String(20))
    terms_accepted_at: Mapped[datetime | None]
    # Anti-brute-force par compte (délibération CNIL 2022-100).
    failed_logins: Mapped[int] = mapped_column(default=0, server_default="0")
    locked_until: Mapped[datetime | None]
    # Incrémenté à chaque réinitialisation de mot de passe ou « déconnecter partout ».
    token_version: Mapped[int] = mapped_column(default=0, server_default="0")
    # Double authentification par code envoyé par e-mail.
    two_factor_enabled: Mapped[bool] = mapped_column(default=False, server_default="0")
