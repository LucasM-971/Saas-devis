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


def authorize_sender(document, user: User) -> None:
    require_verified_email(user)
    document.sender_id = user.id
    document.sender_version = user.recovery_version


def sender_active(db, document) -> bool:
    from sqlalchemy import select
    if not document.sender_id:
        return False
    return db.scalar(
        select(User.id).join(Membership, Membership.user_id == User.id).where(
            User.id == document.sender_id,
            User.is_active.is_(True),
            User.email_verified_at.is_not(None),
            User.recovery_version == document.sender_version,
            Membership.company_id == document.company_id,
            Membership.status == "active",
            Membership.role.in_(WRITER_ROLES),
        ).with_for_update()
    ) is not None


def document_allowed(db, membership, kind, document_id):
    from app.models.document_grant import DocumentGrant

    if membership.role == "owner":
        return True
    if membership.role not in ("admin", "member"):
        return False
    grant = db.get(DocumentGrant, (membership.id, kind, document_id))
    return grant is not None and grant.company_id == membership.company_id
