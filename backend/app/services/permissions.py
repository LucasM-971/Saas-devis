"""Autorisation par rôle : owner > admin > member > viewer (lecture seule)."""

from fastapi import HTTPException, status

from app.core.rate_limit import DOCUMENT_WRITE_LIMITER, check_rate_limit
from app.core.security import verify_password
from app.models import Membership, User

WRITER_ROLES = ("owner", "admin", "member")
ADMIN_ROLES = ("owner", "admin")


def require_owner_password(membership: Membership, user: User, password: str | None) -> None:
    if membership.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Opération réservée au propriétaire.")
    require_verified_email(user)
    check_rate_limit(DOCUMENT_WRITE_LIMITER, f"user:{user.id}")
    if not password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Confirmez votre mot de passe")
    if not verify_password(password, user.password_hash):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Mot de passe incorrect")


def require_writer(membership: Membership) -> None:
    if membership.role not in WRITER_ROLES:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Votre rôle (lecteur) ne permet pas de modifier les données.",
        )


# Les envois d'e-mails (devis, invitations) exigent une adresse prouvée : sans ça,
# n'importe qui pourrait s'inscrire et se servir de la plateforme pour spammer.
def require_verified_email(user: User | None) -> None:
    if user is None or user.email_verified_at is None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Vérifiez votre adresse e-mail avant d'envoyer des e-mails depuis Quottra.",
        )


def require_admin(membership: Membership) -> None:
    if membership.role not in ADMIN_ROLES:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Seul un propriétaire ou un admin peut modifier la configuration.",
        )
