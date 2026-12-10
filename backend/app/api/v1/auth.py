import hashlib
import logging
import secrets
import smtplib
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession, is_demo_account
from app.api.v1.companies import serialize_company
from app.config import settings
from app.core.legal import TERMS_VERSION
from app.core.rate_limit import (
    AUTH_LIMITER,
    VERIFY_EMAIL_LIMITER,
    check_rate_limit,
    rate_limited,
)
from app.core.security import (
    create_access_token,
    create_email_verification_token,
    email_token_matches,
    email_token_user_id,
    hash_password,
    verify_password,
)
from app.email.sender import EmailNotConfigured, render_template, send_email
from app.models import AuditLog, Company, Membership, PasswordResetToken, User
from sqlalchemy import func
from app.schemas.auth import (
    LoginIn,
    MembershipOut,
    ProfileUpdateIn,
    RegisterIn,
    TokenOut,
    UserOut,
)
from app.services.slugs import unique_company_slug

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
logger = logging.getLogger(__name__)

# Durée de validité d'un lien de réinitialisation de mot de passe.
RESET_TOKEN_TTL = timedelta(hours=1)

# Préférences de notification par défaut (aligné sur Réglages › Notifications).
DEFAULT_NOTIFICATION_PREFS = {
    "new_lead": True,
    "quote_accepted": True,
    "quote_refused": False,
    "weekly": True,
}

_auth_rate_limit = Depends(rate_limited(AUTH_LIMITER))


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# E-mail de confirmation d'adresse. Un échec d'envoi ne bloque pas l'inscription :
# l'utilisateur peut redemander le lien depuis le dashboard.
def _send_verification_email(user: User) -> None:
    token = create_email_verification_token(user.id, user.email)
    verify_url = f"{settings.frontend_url}/verify-email?token={token}"
    try:
        send_email(
            to=user.email,
            subject="Confirmez votre adresse e-mail — Quottra",
            html=render_template("verify_email.html", verify_url=verify_url),
        )
    except (EmailNotConfigured, smtplib.SMTPException, OSError):
        logger.exception("Envoi de l'e-mail de vérification impossible (user %s)", user.id)


def _user_out(db: DbSession, user: User) -> UserOut:
    rows = db.execute(
        select(Membership, Company).join(Company, Membership.company_id == Company.id).where(
            Membership.user_id == user.id
        )
    ).all()
    memberships = [MembershipOut(company=serialize_company(c), role=m.role) for m, c in rows]
    return UserOut(
        id=user.id,
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        email_verified=user.email_verified_at is not None,
        notification_prefs={**DEFAULT_NOTIFICATION_PREFS, **(user.notification_prefs or {})},
        memberships=memberships,
    )


MAX_FAILED_LOGINS = 5
LOCK_DURATION = timedelta(minutes=15)


# Crée un compte + sa première entreprise (rôle owner) et renvoie un token.
@router.post(
    "/register",
    response_model=TokenOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[_auth_rate_limit],
)
def register(payload: RegisterIn, db: DbSession) -> TokenOut:
    if db.scalar(select(User.id).where(User.email == payload.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Cet email est déjà utilisé")
    if not payload.accept_terms:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Vous devez accepter les conditions générales pour créer un compte.",
        )

    user = User(
        email=payload.email,
        password_hash=hash_password(payload.password),
        first_name=payload.first_name,
        last_name=payload.last_name,
        terms_version=TERMS_VERSION,
        terms_accepted_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db.add(user)
    db.flush()

    company = Company(
        public_id=str(uuid.uuid4()),
        name=payload.company_name,
        slug=unique_company_slug(db, payload.company_name),
    )
    db.add(company)
    db.flush()

    db.add(Membership(user_id=user.id, company_id=company.id, role="owner"))
    db.commit()
    _send_verification_email(user)

    return TokenOut(access_token=create_access_token(str(user.id), version=user.token_version or 0))


class VerifyEmailIn(BaseModel):
    token: str = Field(max_length=200)


# Lien reçu par e-mail : prouve que l'utilisateur possède l'adresse du compte.
@router.post(
    "/verify-email",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[_auth_rate_limit],
)
def verify_email(payload: VerifyEmailIn, db: DbSession) -> None:
    user_id = email_token_user_id(payload.token)
    user = db.get(User, user_id) if user_id is not None else None
    if user is None or not email_token_matches(payload.token, user.email):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Lien invalide ou expiré : demandez un nouvel e-mail de vérification.",
        )
    if user.email_verified_at is None:
        user.email_verified_at = datetime.now(timezone.utc).replace(tzinfo=None)
        db.commit()


# Renvoie le lien de vérification (3 fois par heure au plus).
@router.post("/verify-email/resend", status_code=status.HTTP_204_NO_CONTENT)
def resend_verification_email(current_user: CurrentUser) -> None:
    if current_user.email_verified_at is not None:
        return
    check_rate_limit(VERIFY_EMAIL_LIMITER, f"user:{current_user.id}")
    _send_verification_email(current_user)


@router.post("/login", response_model=TokenOut, dependencies=[_auth_rate_limit])
def login(payload: LoginIn, db: DbSession) -> TokenOut:
    user = db.scalar(select(User).where(User.email == payload.email))
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if user is not None and user.locked_until and user.locked_until > now:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Compte temporairement bloqué")
    if user is None or not verify_password(payload.password, user.password_hash):
        # Pas de blocage pour le compte démo : son mot de passe est public, le bloquer
        # ne protégerait rien et couperait la démo pour tout le monde.
        if user is not None and not is_demo_account(user):
            # Délibération CNIL 2022-100 : blocage temporaire après échecs répétés.
            user.failed_logins = (user.failed_logins or 0) + 1
            if user.failed_logins >= MAX_FAILED_LOGINS:
                user.locked_until = now + LOCK_DURATION
                user.failed_logins = 0
            db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Identifiants invalides")
    if user.failed_logins or user.locked_until:
        user.failed_logins = 0
        user.locked_until = None
        db.commit()
    return TokenOut(access_token=create_access_token(str(user.id), version=user.token_version or 0))


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str = Field(max_length=64)
    password: str = Field(min_length=12, max_length=128)


# Demande de réinitialisation : répond toujours 204 (pas d'énumération d'emails).
@router.post(
    "/forgot-password",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[_auth_rate_limit],
)
def forgot_password(payload: ForgotPasswordIn, db: DbSession) -> None:
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or not user.is_active:
        return

    token = secrets.token_urlsafe(32)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=_hash_token(token),
            expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + RESET_TOKEN_TTL,
        )
    )
    db.commit()

    reset_url = f"{settings.frontend_url}/reset-password?token={token}"
    send_email(
        to=user.email,
        subject="Réinitialisation de votre mot de passe — Quottra",
        html=render_template("reset_password.html", reset_url=reset_url),
    )


@router.post(
    "/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[_auth_rate_limit],
)
def reset_password(payload: ResetPasswordIn, db: DbSession) -> None:
    entry = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == _hash_token(payload.token)
        )
    )
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if entry is None or entry.used_at is not None or entry.expires_at < now:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Lien invalide ou expiré : refaites une demande."
        )

    user = db.get(User, entry.user_id)
    if user is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Compte introuvable")
    user.password_hash = hash_password(payload.password)
    # Révoque les sessions ouvertes (art. 32) : un mot de passe changé coupe tout.
    user.token_version = (user.token_version or 0) + 1
    # Invalide les autres liens de reset encore actifs
    others = db.scalars(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None)
        )
    ).all()
    for token in others:
        token.used_at = now
    db.commit()


@router.get("/me", response_model=UserOut)
def me(current_user: CurrentUser, db: DbSession) -> UserOut:
    return _user_out(db, current_user)


# Mise à jour du profil (page Réglages › Profil).
@router.patch("/me", response_model=UserOut)
def update_me(payload: ProfileUpdateIn, current_user: CurrentUser, db: DbSession) -> UserOut:
    if payload.first_name is not None:
        current_user.first_name = payload.first_name or None
    if payload.last_name is not None:
        current_user.last_name = payload.last_name or None
    if payload.notification_prefs is not None:
        # Seules les clés connues sont conservées (pas de JSON arbitraire en base).
        current_user.notification_prefs = {
            k: bool(v) for k, v in payload.notification_prefs.items()
            if k in DEFAULT_NOTIFICATION_PREFS
        }
    db.commit()
    db.refresh(current_user)
    return _user_out(db, current_user)


class AccountDeleteIn(BaseModel):
    password: str


# Effacement du compte (RGPD art. 17). Refusé si l'utilisateur est le seul
# propriétaire d'une entreprise : il doit d'abord la supprimer ou transmettre la propriété.
@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_me(payload: AccountDeleteIn, user: CurrentUser, db: DbSession) -> None:
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Confirmation invalide")
    owned = db.scalars(
        select(Membership.company_id).where(Membership.user_id == user.id, Membership.role == "owner")
    ).all()
    for company_id in owned:
        owners = db.scalar(
            select(func.count()).select_from(Membership).where(
                Membership.company_id == company_id, Membership.role == "owner"
            )
        )
        if owners <= 1:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "Vous êtes seul propriétaire d'une entreprise : supprimez-la ou transmettez-la d'abord.",
            )
    # Journal d'audit : on retire le nom figé de l'auteur supprimé.
    for log in db.scalars(select(AuditLog).where(AuditLog.actor_user_id == user.id)):
        if isinstance(log.meta, dict):
            log.meta = {**log.meta, "actor": "Compte supprimé"}
    db.delete(user)
    db.commit()


# « Se déconnecter de tous les appareils » : révoque tous les jetons émis.
@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all(user: CurrentUser, db: DbSession) -> None:
    user.token_version = (user.token_version or 0) + 1
    db.commit()
