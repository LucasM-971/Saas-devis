import hashlib
import hmac
import logging
import secrets
import smtplib
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import require_recent_auth, CurrentUser, DbSession, is_demo_account
from app.api.v1.admin import is_superadmin
from app.api.v1.companies import serialize_company
from app.config import settings
from app.core.legal import TERMS_VERSION
from app.core.password_policy import NewPassword
from app.core.rate_limit import (
    AUTH_LIMITER,
    RESET_EMAIL_LIMITER,
    TWO_FACTOR_EMAIL_LIMITER,
    VERIFY_EMAIL_LIMITER,
    _client_ip,
    check_rate_limit,
    rate_limited,
)
from app.core.security import (
    create_email_verification_token,
    email_token_matches,
    email_token_user_id,
    hash_password,
    password_upgrade_needed,
    verify_password,
)
from app.email import notifications
from app.email.sender import EmailNotConfigured, render_template, send_email
from app.models import AuditLog, AuthSession, Company, LoginChallenge, Membership, PasswordResetToken, User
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
from app.services.sessions import browser_session_requested, clear_cookie, open_session, revoke_all

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
logger = logging.getLogger(__name__)

# Durée de validité d'un lien de réinitialisation de mot de passe.
RESET_TOKEN_TTL = timedelta(minutes=15)

# Préférences de notification par défaut (aligné sur Réglages › Notifications).
DEFAULT_NOTIFICATION_PREFS = {
    "new_lead": True,
    "quote_accepted": True,
    "quote_refused": False,
    "weekly": True,
    # Sécurité : e-mail à chaque nouvelle connexion.
    "login_alert": True,
    # Un e-mail par événement du journal d'activité (propriétaires et admins).
    "activity": False,
}

# A2F : code à 6 chiffres valable 10 minutes, 5 essais au plus.
TWO_FACTOR_TTL = timedelta(minutes=10)
TWO_FACTOR_MAX_ATTEMPTS = 5

_auth_rate_limit = Depends(rate_limited(AUTH_LIMITER))


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# E-mail de confirmation d'adresse. Un échec d'envoi ne bloque pas l'inscription :
# l'utilisateur peut redemander le lien depuis le dashboard.
def _verify_url(user: User) -> str:
    token = create_email_verification_token(user.id, user.email)
    return f"{settings.frontend_url.rstrip('/')}/verify-email#token={token}"


def _send_verification_email(user: User) -> None:
    verify_url = _verify_url(user)
    try:
        send_email(
            to=user.email,
            subject="Confirmez votre adresse e-mail — Quottra",
            html=render_template("verify_email.html", verify_url=verify_url),
        )
    except (EmailNotConfigured, smtplib.SMTPException, OSError):
        logger.warning("Envoi de l'e-mail de vérification impossible (user %s)", user.id)


def _user_out(db: DbSession, user: User, request: Request) -> UserOut:
    rows = db.execute(
        select(Membership, Company).join(Company, Membership.company_id == Company.id).where(
            Membership.user_id == user.id,
            Membership.status == "active",
            Company.is_active.is_(True) | (Membership.role == "owner"),
        )
    ).all()
    # /auth/me reste en cache côté navigateur : coordonnées bancaires toujours masquées ici,
    # l'IBAN complet ne sort que par /companies/current (propriétaire et admins).
    memberships = [MembershipOut(company=serialize_company(c), role=m.role) for m, c in rows]
    return UserOut(
        id=user.id,
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        email_verified=user.email_verified_at is not None,
        two_factor_enabled=bool(user.two_factor_enabled),
        is_superadmin=is_superadmin(user, request),
        notification_prefs={**DEFAULT_NOTIFICATION_PREFS, **(user.notification_prefs or {})},
        memberships=memberships,
    )


MAX_FAILED_LOGINS = 5
LOCK_DURATION = timedelta(minutes=15)


class RegisterOut(BaseModel):
    verification_required: bool = True


# Crée un compte + sa première entreprise (rôle owner). Une adresse déjà inscrite reçoit
# un 409 explicite ; la session ne s'ouvre qu'après confirmation de l'adresse.
@router.post(
    "/register",
    response_model=RegisterOut,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[_auth_rate_limit],
)
def register(payload: RegisterIn, db: DbSession) -> RegisterOut:
    if not payload.accept_terms:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Vous devez accepter les conditions générales pour créer un compte.",
        )
    existing = db.scalar(select(User).where(User.email == payload.email))
    if existing is not None:
        # Choix produit (18/12/2026) : on dit clairement que l'adresse a déjà un compte,
        # plutôt que d'envoyer un e-mail de réinitialisation qui déroutait les utilisateurs.
        raise HTTPException(status.HTTP_409_CONFLICT, "Cet email est déjà utilisé")
    password_hash = hash_password(payload.password)

    user = User(
        email=payload.email,
        password_hash=password_hash,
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
    try:
        db.commit()
    except IntegrityError:
        # Inscription concurrente sur la même adresse.
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Cet email est déjà utilisé") from None
    # Un seul e-mail : bienvenue + lien de confirmation d'adresse (hors requête).
    subject, html = notifications.welcome_email(
        first_name=user.first_name, company_name=company.name, verify_url=_verify_url(user)
    )
    notifications.send_in_background(to=user.email, subject=subject, html=html)
    return RegisterOut()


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


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _prefs(user: User) -> dict[str, bool]:
    return {**DEFAULT_NOTIFICATION_PREFS, **(user.notification_prefs or {})}


def _code_hash(user: User, token: str, code: str) -> str:
    message = f"{user.token_version}:{token}:{code}".encode()
    return hmac.new(settings.secret_key.encode(), message, hashlib.sha256).hexdigest()


# Crée un défi A2F et envoie le code par e-mail ; renvoie le jeton du défi.
def _start_challenge(db: DbSession, user: User, purpose: str, new_email: str | None = None) -> str:
    check_rate_limit(TWO_FACTOR_EMAIL_LIMITER, f"user:{user.id}:{purpose}")
    token = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(
        LoginChallenge(
            user_id=user.id,
            token_hash=_hash_token(token),
            code_hash=_code_hash(user, token, code),
            purpose=purpose,
            expires_at=_now() + TWO_FACTOR_TTL,
            new_email=new_email,
        )
    )
    subject, html = notifications.two_factor_code_email(
        first_name=user.first_name, code=code, purpose=purpose
    )
    if not notifications.safe_send(to=new_email or user.email, subject=subject, html=html):
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Envoi du code impossible pour le moment, réessayez dans quelques minutes.",
        )
    db.commit()
    return token


# Vérifie un code A2F ; un défi épuisé ou expiré est inutilisable.
def _consume_challenge(
    db: DbSession, token: str, code: str, *purposes: str, user_id: int | None = None,
) -> User:
    entry = db.scalar(
        select(LoginChallenge)
        .where(LoginChallenge.token_hash == _hash_token(token))
        .with_for_update()
    )
    now = _now()
    if (
        entry is None
        or entry.purpose not in purposes
        or (user_id is not None and entry.user_id != user_id)
        or entry.used_at is not None
        or entry.expires_at <= now
        or entry.attempts >= TWO_FACTOR_MAX_ATTEMPTS
    ):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Code expiré : recommencez pour en recevoir un nouveau."
        )
    user = db.scalar(
        select(User).where(User.id == entry.user_id).with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None or not user.is_active or (
        entry.purpose == "login" and not user.two_factor_enabled
    ) or (entry.purpose == "enable" and user.two_factor_enabled) or (
        entry.purpose == "login_locked" and user.email_verified_at is None
    ):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Code expiré ou devenu invalide.")
    if not secrets.compare_digest(entry.code_hash, _code_hash(user, token, code)):
        entry.attempts += 1
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Code incorrect")
    entry.used_at = now
    return user


# Alerte « nouvelle connexion » (hors requête), si l'utilisateur ne l'a pas coupée.
def _notify_login(user: User, request: Request) -> None:
    if is_demo_account(user) or not _prefs(user).get("login_alert"):
        return
    subject, html = notifications.login_alert_email(
        first_name=user.first_name,
        when=_now(),
        ip=_client_ip(request),
        user_agent=request.headers.get("user-agent", ""),
    )
    notifications.send_in_background(to=user.email, subject=subject, html=html)


def login_challenge(db: DbSession, user: User, purpose: str = "login") -> TokenOut:
    return TokenOut(
        access_token=None,
        two_factor_required=True,
        challenge_token=_start_challenge(db, user, purpose),
    )


@router.post("/login", response_model=TokenOut, dependencies=[_auth_rate_limit])
def login(payload: LoginIn, request: Request, response: Response, db: DbSession) -> TokenOut:
    browser_session_requested(request)
    if settings.environment == "demo" and payload.email != settings.demo_account_email:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Identifiants invalides")
    user = db.scalar(select(User).where(User.email == payload.email).with_for_update())
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if user is None or not user.is_active or (settings.environment == "prod" and is_demo_account(user)) or not verify_password(payload.password, user.password_hash):
        # Pas de blocage pour le compte démo : son mot de passe est public, le bloquer
        # ne protégerait rien et couperait la démo pour tout le monde.
        if user is not None and not is_demo_account(user):
            if user.locked_until and user.locked_until > now:
                raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Compte temporairement bloqué")
            # Délibération CNIL 2022-100 : blocage temporaire après échecs répétés.
            user.failed_logins = (user.failed_logins or 0) + 1
            if user.failed_logins >= MAX_FAILED_LOGINS:
                user.locked_until = now + LOCK_DURATION
                user.failed_logins = 0
            db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Identifiants invalides")
    # Adresse non confirmée : même refus qu'un mauvais mot de passe (audit C2), sinon
    # s'inscrire puis se connecter révélerait si l'adresse avait déjà un compte.
    if user.email_verified_at is None and not is_demo_account(user):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Identifiants invalides")
    if password_upgrade_needed(payload.password, user.password_hash):
        user.password_hash = hash_password(payload.password)
    if user.locked_until and user.locked_until > now and not is_demo_account(user):
        if user.email_verified_at is None:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Compte temporairement bloqué")
        return login_challenge(db, user, "login_locked")
    user.failed_logins = 0
    user.locked_until = None
    if user.two_factor_enabled and not is_demo_account(user):
        return login_challenge(db, user)
    _notify_login(user, request)
    return open_session(db, user, request, response)


class TwoFactorCodeIn(BaseModel):
    challenge_token: str = Field(max_length=64)
    code: str = Field(pattern=r"^[0-9]{6}$")


# Deuxième étape de la connexion : code A2F reçu par e-mail.
@router.post("/login/2fa", response_model=TokenOut, dependencies=[_auth_rate_limit])
def login_two_factor(payload: TwoFactorCodeIn, request: Request, response: Response, db: DbSession) -> TokenOut:
    browser_session_requested(request)
    user = _consume_challenge(db, payload.challenge_token, payload.code, "login", "login_locked")
    user.failed_logins = 0
    user.locked_until = None
    result = open_session(db, user, request, response, mfa=True)
    _notify_login(user, request)
    return result


class ChallengeOut(BaseModel):
    challenge_token: str


# Activation de l'A2F, étape 1 : envoie un code à l'adresse du compte (vérifiée).
@router.post("/2fa/setup", response_model=ChallengeOut, dependencies=[_auth_rate_limit])
def two_factor_setup(current_user: CurrentUser, db: DbSession) -> ChallengeOut:
    if is_demo_account(current_user) or current_user.two_factor_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "L’activation est indisponible pour ce compte.")
    if current_user.email_verified_at is None:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Vérifiez votre adresse e-mail avant d’activer l’A2F."
        )
    return ChallengeOut(challenge_token=_start_challenge(db, current_user, "enable"))


# Activation de l'A2F, étape 2 : le code prouve que la boîte mail reçoit bien les codes.
@router.post("/2fa/enable", status_code=status.HTTP_204_NO_CONTENT, dependencies=[_auth_rate_limit])
def two_factor_enable(
    payload: TwoFactorCodeIn, current_user: CurrentUser, db: DbSession, request: Request, response: Response,
) -> None:
    browser = browser_session_requested(request)
    user = _consume_challenge(
        db, payload.challenge_token, payload.code, "enable", user_id=current_user.id
    )
    user.two_factor_enabled = True
    revoke_all(db, user)
    if browser:
        open_session(db, user, request, response, mfa=True)
    else:
        db.commit()
    subject, html = notifications.two_factor_status_email(
        first_name=current_user.first_name, enabled=True
    )
    notifications.send_in_background(to=current_user.email, subject=subject, html=html)


class PasswordConfirmIn(BaseModel):
    password: str


@router.post("/2fa/disable", status_code=status.HTTP_204_NO_CONTENT, dependencies=[_auth_rate_limit])
def two_factor_disable(
    payload: PasswordConfirmIn, current_user: CurrentUser, db: DbSession, request: Request, response: Response,
) -> None:
    browser = browser_session_requested(request)
    user = db.get(User, current_user.id, with_for_update=True, populate_existing=True)
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Mot de passe incorrect")
    if not user.two_factor_enabled:
        return
    user.two_factor_enabled = False
    revoke_all(db, user)
    if browser:
        open_session(db, user, request, response)
    else:
        db.commit()
    subject, html = notifications.two_factor_status_email(
        first_name=current_user.first_name, enabled=False
    )
    notifications.send_in_background(to=current_user.email, subject=subject, html=html)


class EmailChangeIn(BaseModel):
    new_email: EmailStr = Field(max_length=255)
    password: str


def _email_taken(db: DbSession, email: str, user_id: int) -> bool:
    return db.scalar(select(User.id).where(User.email == email, User.id != user_id)) is not None


# Changement d'adresse, étape 1 : mot de passe vérifié, code envoyé à la NOUVELLE adresse.
@router.post("/email/change", response_model=ChallengeOut, dependencies=[_auth_rate_limit])
def email_change_request(payload: EmailChangeIn, current_user: CurrentUser, db: DbSession) -> ChallengeOut:
    if is_demo_account(current_user):
        raise HTTPException(status.HTTP_409_CONFLICT, "Indisponible pour le compte de démonstration.")
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Mot de passe incorrect")
    new_email = payload.new_email.strip().lower()
    if new_email == current_user.email.lower():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "C’est déjà votre adresse actuelle.")
    if _email_taken(db, new_email, current_user.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette adresse est déjà utilisée par un autre compte.")
    return ChallengeOut(
        challenge_token=_start_challenge(db, current_user, "change_email", new_email=new_email)
    )


# Changement d'adresse, étape 2 : le code reçu prouve la possession de la nouvelle boîte.
@router.post("/email/confirm", status_code=status.HTTP_204_NO_CONTENT, dependencies=[_auth_rate_limit])
def email_change_confirm(
    payload: TwoFactorCodeIn, current_user: CurrentUser, db: DbSession, request: Request, response: Response,
) -> None:
    browser = browser_session_requested(request)
    entry = db.scalar(
        select(LoginChallenge).where(LoginChallenge.token_hash == _hash_token(payload.challenge_token))
    )
    new_email = entry.new_email if entry else None
    user = _consume_challenge(
        db, payload.challenge_token, payload.code, "change_email", user_id=current_user.id
    )
    if not new_email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Code expiré ou devenu invalide.")
    if _email_taken(db, new_email, user.id):
        db.commit()
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette adresse est déjà utilisée par un autre compte.")
    old_email, first_name = user.email, user.first_name
    user.recovery_version += 1
    user.email = new_email
    user.email_verified_at = _now()
    # Les autres défis en attente (envoyés à l'ancienne adresse) deviennent caducs.
    revoke_all(db, user)
    if browser:
        open_session(db, user, request, response, mfa=user.two_factor_enabled)
    else:
        db.commit()
    subject, html = notifications.email_changed_email(first_name=first_name, new_email=new_email)
    notifications.send_in_background(to=old_email, subject=subject, html=html)


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str = Field(max_length=64)
    # Même règle qu'à l'inscription (8 caractères dont un spécial).
    password: NewPassword


class ResetTokenIn(BaseModel):
    token: str = Field(max_length=64)


# Demande de réinitialisation : répond toujours 204 (pas d'énumération d'emails).
@router.post(
    "/forgot-password",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[_auth_rate_limit],
)
def forgot_password(payload: ForgotPasswordIn, db: DbSession) -> None:
    try:
        check_rate_limit(RESET_EMAIL_LIMITER, payload.email.casefold())
    except HTTPException:
        return
    user = db.scalar(select(User).where(User.email == payload.email).with_for_update()
                     .execution_options(populate_existing=True))
    if user is None or not user.is_active or user.email.casefold() != payload.email.casefold():
        return

    token = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db.add(
        PasswordResetToken(
            recovery_version=user.recovery_version,
            user_id=user.id,
            token_hash=_hash_token(token),
            created_at=now,
            expires_at=now + RESET_TOKEN_TTL,
        )
    )
    db.commit()

    reset_url = f"{settings.frontend_url.rstrip('/')}/reset-password#token={token}"
    try:
        send_email(
            to=user.email,
            subject="Réinitialisation de votre mot de passe — Quottra",
            html=render_template("reset_password.html", reset_url=reset_url),
        )
    except (EmailNotConfigured, smtplib.SMTPException, OSError):
        # Toujours 204 : une erreur ici trahirait l'existence du compte.
        logger.warning("Envoi de l'e-mail de réinitialisation impossible")


def _valid_reset_entry(
    db: DbSession, token: str, now: datetime, *, lock: bool = False,
) -> PasswordResetToken:
    statement = select(PasswordResetToken).where(PasswordResetToken.token_hash == _hash_token(token))
    entry = db.scalar(
        statement.with_for_update().execution_options(populate_existing=True) if lock else statement
    )
    if (
        entry is None
        or entry.used_at is not None
        or entry.recovery_version is None
        or min(entry.expires_at, entry.created_at + RESET_TOKEN_TTL) <= now
    ):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Lien invalide ou expiré : refaites une demande."
        )
    return entry


# Vérifie un lien de reset à l'ouverture de la page (lien valable 15 minutes).
@router.post(
    "/reset-password/check",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[_auth_rate_limit],
)
def check_reset_token(payload: ResetTokenIn, db: DbSession) -> None:
    entry = _valid_reset_entry(db, payload.token, _now())
    user = db.get(User, entry.user_id)
    if not user or not user.is_active or entry.recovery_version != user.recovery_version:
        raise HTTPException(400, "Lien invalide ou expiré : refaites une demande.")


@router.post(
    "/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[_auth_rate_limit],
)
def reset_password(payload: ResetPasswordIn, db: DbSession) -> None:
    # Tous les jetons d'un compte prennent le même verrou avant leur consommation.
    candidate = _valid_reset_entry(db, payload.token, _now())
    password_hash = hash_password(payload.password)
    user = db.get(User, candidate.user_id, with_for_update=True)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Lien invalide ou expiré")
    now = _now()
    entry = _valid_reset_entry(db, payload.token, now, lock=True)
    if entry.recovery_version != user.recovery_version:
        raise HTTPException(400, "Lien invalide ou expiré : refaites une demande.")
    user.recovery_version += 1
    user.password_hash = password_hash
    # Le lien reçu par e-mail prouve la possession de l'adresse.
    if user.email_verified_at is None:
        user.email_verified_at = now
    user.failed_logins = 0
    user.locked_until = None
    # Révoque les sessions ouvertes (art. 32) : un mot de passe changé coupe tout.
    revoke_all(db, user)
    # Invalide les autres liens de reset encore actifs
    others = db.scalars(
        select(PasswordResetToken).where(
            PasswordResetToken.user_id == user.id, PasswordResetToken.used_at.is_(None)
        ).with_for_update().execution_options(populate_existing=True)
    ).all()
    for token in others:
        token.used_at = now
    db.commit()
    subject, html = notifications.password_changed_email(first_name=user.first_name, when=now)
    notifications.send_in_background(to=user.email, subject=subject, html=html)


@router.get("/me", response_model=UserOut)
def me(current_user: CurrentUser, db: DbSession, request: Request) -> UserOut:
    return _user_out(db, current_user, request)


# Mise à jour du profil (page Réglages › Profil).
@router.patch("/me", response_model=UserOut)
def update_me(
    payload: ProfileUpdateIn, current_user: CurrentUser, db: DbSession, request: Request
) -> UserOut:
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
    return _user_out(db, current_user, request)


class AccountDeleteIn(BaseModel):
    password: str


# Effacement du compte (RGPD art. 17). Refusé si l'utilisateur est le seul
# propriétaire d'une entreprise : il doit d'abord la supprimer ou transmettre la propriété.
@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_recent_auth)])
def delete_me(payload: AccountDeleteIn, user: CurrentUser, db: DbSession) -> None:
    if settings.environment == "prod":
        raise HTTPException(409, "Suppression définitive suspendue")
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
    # Lus avant la suppression : l'objet est détaché après le commit.
    email, first_name = user.email, user.first_name
    db.delete(user)
    db.commit()
    subject, html = notifications.account_deleted_email(
        first_name=first_name, when=datetime.now(timezone.utc)
    )
    notifications.send_in_background(to=email, subject=subject, html=html)


# « Se déconnecter de tous les appareils » : révoque tous les jetons émis.
@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all(user: CurrentUser, db: DbSession, response: Response) -> None:
    locked = db.get(User, user.id, with_for_update=True, populate_existing=True)
    revoke_all(db, locked)
    db.commit()
    clear_cookie(response)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(user: CurrentUser, db: DbSession, request: Request, response: Response) -> None:
    if request.state.session_id:
        db.execute(delete(AuthSession).where(AuthSession.id == request.state.session_id))
    else:
        locked = db.get(User, user.id, with_for_update=True, populate_existing=True)
        revoke_all(db, locked)
    db.commit()
    clear_cookie(response)
