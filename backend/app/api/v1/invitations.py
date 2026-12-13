"""Invitations d'équipe : envoi, consultation, acceptation."""

import hashlib
import html
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select

from app.core.password_policy import password_problem
from app.api.deps import ActiveMembership, DbSession, is_demo_account
from app.api.v1.auth import login_challenge
from app.config import settings
from app.services.features import seat_limit
from app.core.rate_limit import AUTH_LIMITER, rate_limited
from app.core.legal import TERMS_VERSION
from app.core.security import hash_password, verify_password
from app.email.sender import render_template, send_email
from app.models import Company, Invitation, Membership, User
from app.schemas.auth import TokenOut
from app.services import audit_service
from app.services.permissions import require_admin, require_verified_email
from app.services.send_caps import reserve_email
from app.services.sessions import browser_session_requested, open_session

router = APIRouter(prefix="/api/v1/invitations", tags=["invitations"])

INVITE_TTL = timedelta(days=7)

# Rôles attribuables par invitation (le rôle owner ne se délègue pas).
INVITABLE_ROLES = ("admin", "member", "viewer")

ROLE_LABELS = {"admin": "Administrateur", "member": "Membre", "viewer": "Lecteur"}

# Rate limit anti brute-force sur les endpoints publics
_auth_rate_limit = Depends(rate_limited(AUTH_LIMITER))


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class InviteIn(BaseModel):
    # Colonne String(255) : au-delà, l'INSERT échouerait en DataError (500).
    email: EmailStr = Field(max_length=255)
    role: str = "member"


class InviteOut(BaseModel):
    id: str
    email: str
    role: str
    expiresAt: str


class LookupOut(BaseModel):
    email: str
    companyName: str
    role: str
    inviterName: str | None = None
    userExists: bool


class AcceptIn(BaseModel):
    token: str = Field(max_length=64)
    # Nouveau compte : mot de passe à créer ; compte existant : mot de passe actuel.
    # Règle de complexité vérifiée seulement à la création : un compte existant
    # peut avoir un mot de passe antérieur plus court.
    password: str = Field(min_length=1, max_length=128)
    first_name: str | None = Field(default=None, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)


class LookupIn(BaseModel):
    token: str = Field(max_length=64)


# Membres + invitations encore valides ne dépassent pas le nombre d'utilisateurs de l'offre.
def _assert_seat_available(db, company_id: int) -> Company:
    # Même ordre de verrouillage pour créer et accepter une invitation.
    company = db.get(Company, company_id, with_for_update=True, populate_existing=True)
    if company is None or not company.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Aucune entreprise active")
    limit = seat_limit(company.plan)
    members = db.scalar(
        select(func.count()).select_from(Membership).where(Membership.company_id == company_id).with_for_update()
    ) or 0
    pending = db.scalar(
        select(func.count()).select_from(Invitation).where(
            Invitation.company_id == company_id,
            Invitation.status == "pending",
            Invitation.expires_at > _now(),
        ).with_for_update()
    ) or 0
    if members + pending >= limit:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"Limite d'utilisateurs atteinte ({limit} sur votre offre) : passez à l'offre supérieure",
        )
    return company


# Invite un coéquipier : crée le jeton et envoie l'e-mail d'invitation.
@router.post("", response_model=InviteOut, status_code=status.HTTP_201_CREATED)
def invite(payload: InviteIn, db: DbSession, membership: ActiveMembership) -> InviteOut:
    require_admin(membership)
    require_verified_email(db.get(User, membership.user_id))
    if payload.role not in INVITABLE_ROLES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Rôle non attribuable")

    company_id = membership.company_id
    company = _assert_seat_available(db, company_id)
    already_member = db.scalar(
        select(Membership.id)
        .join(User, Membership.user_id == User.id)
        .where(Membership.company_id == company_id, User.email == payload.email)
        .with_for_update()
    )
    if already_member:
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette personne fait déjà partie de l'équipe")

    pending = db.scalar(
        select(Invitation.id).where(
            Invitation.company_id == company_id,
            Invitation.email == payload.email,
            Invitation.status == "pending",
            Invitation.expires_at > _now(),
        ).with_for_update()
    )
    if pending:
        raise HTTPException(status.HTTP_409_CONFLICT, "Une invitation est déjà en attente pour cet e-mail")

    token = secrets.token_urlsafe(32)
    invitation = Invitation(
        company_id=company_id,
        email=payload.email,
        role=payload.role,
        token_hash=_hash_token(token),
        invited_by=membership.user_id,
        expires_at=_now() + INVITE_TTL,
    )
    db.add(invitation)

    inviter = db.get(User, membership.user_id)
    inviter_name = (
        (" ".join(p for p in [inviter.first_name, inviter.last_name] if p) or inviter.email)
        if inviter
        else "Un membre de l'équipe"
    )
    reserve_email(company_id, invitations=True)
    send_email(
        to=payload.email,
        subject=f"Invitation à rejoindre {company.name} sur Quottra",
        html=render_template(
            "invite_user.html",
            company_name=html.escape(company.name),
            inviter_name=html.escape(inviter_name),
            role_label=ROLE_LABELS[payload.role],
            invite_url=f"{settings.frontend_url.rstrip('/')}/accept-invite#token={token}",
            privacy_url=f"{settings.frontend_url}/confidentialite",
        ),
    )

    audit_service.record(
        db, company_id=company_id, type_="member",
        action="a invité un membre", target=payload.email,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(invitation)
    return InviteOut(
        id=str(invitation.id),
        email=invitation.email,
        role=invitation.role,
        expiresAt=invitation.expires_at.isoformat(),
    )


# Révoque une invitation en attente.
@router.delete("/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke(invitation_id: int, db: DbSession, membership: ActiveMembership) -> None:
    require_admin(membership)
    invitation = db.get(Invitation, invitation_id, with_for_update=True)
    if invitation is None or invitation.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Invitation introuvable")
    if invitation.status != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette invitation n'est plus en attente")
    invitation.status = "revoked"
    audit_service.record(
        db, company_id=membership.company_id, type_="member",
        action="a révoqué l'invitation de", target=invitation.email,
        actor_user_id=membership.user_id,
    )
    db.commit()


def _get_valid_invitation(db: DbSession, token: str, *, lock: bool = False) -> Invitation:
    statement = select(Invitation).where(Invitation.token_hash == _hash_token(token))
    invitation = db.scalar(statement.with_for_update().execution_options(populate_existing=True) if lock else statement)
    if invitation is None or invitation.status != "pending" or invitation.expires_at < _now():
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Invitation invalide, expirée ou déjà utilisée. Demandez un nouveau lien.",
        )
    return invitation


# Détails d'une invitation (page publique d'acceptation).
@router.post("/lookup", response_model=LookupOut, dependencies=[_auth_rate_limit])
def lookup(payload: LookupIn, db: DbSession) -> LookupOut:
    invitation = _get_valid_invitation(db, payload.token)
    company = db.get(Company, invitation.company_id)
    inviter = db.get(User, invitation.invited_by) if invitation.invited_by else None
    user_exists = bool(db.scalar(select(User.id).where(User.email == invitation.email)))
    return LookupOut(
        email=invitation.email,
        companyName=company.name if company else "",
        role=invitation.role,
        inviterName=(
            (" ".join(p for p in [inviter.first_name, inviter.last_name] if p) or inviter.email)
            if inviter
            else None
        ),
        userExists=user_exists,
    )


# Accepte l'invitation : crée ou vérifie le compte, ajoute le membre.
@router.post("/accept", response_model=TokenOut, dependencies=[_auth_rate_limit])
def accept(payload: AcceptIn, db: DbSession, request: Request, response: Response) -> TokenOut:
    browser_session_requested(request)
    candidate = _get_valid_invitation(db, payload.token)
    company = db.get(Company, candidate.company_id, with_for_update=True)
    invitation = _get_valid_invitation(db, payload.token, lock=True)
    if company is None or not company.is_active:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invitation invalide, expirée ou déjà utilisée")

    user = db.scalar(select(User).where(User.email == invitation.email).with_for_update())
    if user is None:
        problem = password_problem(payload.password)
        if problem:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, problem)
        user = User(
            email=invitation.email,
            password_hash=hash_password(payload.password),
            first_name=payload.first_name,
            last_name=payload.last_name,
            # Acceptation des CGU par le clic « Accepter l'invitation » (mention affichée).
            terms_version=TERMS_VERSION,
            terms_accepted_at=datetime.now(timezone.utc).replace(tzinfo=None),
            email_verified_at=_now(),  # le lien d'invitation prouve l'adresse
        )
        db.add(user)
        db.flush()
    else:
        if not user.is_active or not verify_password(payload.password, user.password_hash):
            raise HTTPException(
                status.HTTP_401_UNAUTHORIZED,
                "Mot de passe incorrect pour ce compte existant.",
            )
        if user.locked_until and user.locked_until > _now() and not is_demo_account(user):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Compte temporairement bloqué")

    existing = db.scalar(
        select(Membership.id).where(
            Membership.user_id == user.id, Membership.company_id == invitation.company_id
        ).with_for_update()
    )
    if existing is None:
        db.add(
            Membership(user_id=user.id, company_id=invitation.company_id, role=invitation.role)
        )

    invitation.status = "accepted"
    invitation.accepted_at = _now()
    audit_service.record(
        db, company_id=invitation.company_id, type_="member",
        action="a rejoint l'équipe", target=invitation.email,
        actor_user_id=user.id,
    )
    if user.two_factor_enabled and not is_demo_account(user):
        return login_challenge(db, user)
    return open_session(db, user, request, response)
