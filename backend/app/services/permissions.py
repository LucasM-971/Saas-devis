"""Autorisation par rôle : owner > admin > member > viewer (lecture seule)."""

from fastapi import HTTPException, status

from app.models import Membership, User

WRITER_ROLES = ("owner", "admin", "member")
ADMIN_ROLES = ("owner", "admin")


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
