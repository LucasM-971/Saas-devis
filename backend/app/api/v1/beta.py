"""Programme bêta (amovible) : code d'accès Pro gratuit 7 jours, puis formulaire de retour.

Activé seulement si BETA_CODES est renseigné. Pour retirer : docs/beta-programme.md.
"""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import ActiveMembership, CurrentUser, DbSession
from app.api.v1.admin import Superadmin
from app.config import settings
from app.models import BetaAccess, Company
from app.services.access import ACCESS_STATUSES

router = APIRouter(prefix="/api/v1/beta", tags=["beta"])

BETA_DAYS = 7
_MANAGER_ROLES = {"owner", "admin"}


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _codes() -> set[str]:
    return {c.strip().upper() for c in settings.beta_codes.split(",") if c.strip()}


def _row(db, company_id: int) -> BetaAccess | None:
    return db.scalar(select(BetaAccess).where(BetaAccess.company_id == company_id))


def _expire_if_needed(db, row: BetaAccess | None, company: Company) -> None:
    """Fin des 7 jours : l'entreprise retrouve son offre d'avant, sauf abonnement payé."""
    if not row or not row.ends_at or row.ends_at > _now() or not row.previous_plan:
        return
    if company.plan == "pro" and company.subscription_status not in ACCESS_STATUSES:
        company.plan = row.previous_plan
    row.previous_plan = None
    db.commit()


class BetaStatusOut(BaseModel):
    enabled: bool  # des codes sont configurés
    decided: bool  # code utilisé ou étape passée
    active: bool
    endsAt: datetime | None
    feedbackDue: bool


class RedeemIn(BaseModel):
    code: str = Field(min_length=1, max_length=64)


class FeedbackIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    liked: str = Field(default="", max_length=4000)
    bugs: str = Field(default="", max_length=4000)
    wishes: str = Field(default="", max_length=4000)


def _status(row: BetaAccess | None) -> BetaStatusOut:
    now = _now()
    ended = bool(row and row.ends_at and row.ends_at <= now)
    return BetaStatusOut(
        enabled=bool(_codes()),
        decided=row is not None,
        active=bool(row and row.ends_at and row.ends_at > now),
        endsAt=row.ends_at if row else None,
        feedbackDue=ended and row.feedback_at is None,
    )


def _require_manager(membership) -> None:
    if membership.role not in _MANAGER_ROLES:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Réservé au propriétaire de l'espace")


@router.get("/status", response_model=BetaStatusOut)
def beta_status(db: DbSession, membership: ActiveMembership) -> BetaStatusOut:
    row = _row(db, membership.company_id)
    company = db.get(Company, membership.company_id)
    _expire_if_needed(db, row, company)
    return _status(row)


@router.post("/redeem", response_model=BetaStatusOut)
def redeem(body: RedeemIn, db: DbSession, membership: ActiveMembership, user: CurrentUser) -> BetaStatusOut:
    _require_manager(membership)
    if _row(db, membership.company_id) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Un code a déjà été utilisé pour cet espace")
    code = body.code.strip().upper()
    if code not in _codes():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Code invalide")
    company = db.get(Company, membership.company_id)
    now = _now()
    row = BetaAccess(
        company_id=company.id, user_id=user.id, code=code,
        activated_at=now, ends_at=now + timedelta(days=BETA_DAYS), previous_plan=company.plan,
    )
    company.plan = "pro"
    company.trial_ends_at = row.ends_at  # accès sans carte jusqu'à la fin des 7 jours
    db.add(row)
    db.commit()
    return _status(row)


@router.post("/skip", response_model=BetaStatusOut)
def skip(db: DbSession, membership: ActiveMembership, user: CurrentUser) -> BetaStatusOut:
    _require_manager(membership)
    row = _row(db, membership.company_id)
    if row is None:
        row = BetaAccess(company_id=membership.company_id, user_id=user.id)
        db.add(row)
        db.commit()
    return _status(row)


@router.post("/feedback", response_model=BetaStatusOut)
def feedback(body: FeedbackIn, db: DbSession, membership: ActiveMembership) -> BetaStatusOut:
    row = _row(db, membership.company_id)
    if row is None or not _status(row).feedbackDue:
        raise HTTPException(status.HTTP_409_CONFLICT, "Aucun retour attendu")
    row.rating = body.rating
    row.liked, row.bugs, row.wishes = body.liked.strip(), body.bugs.strip(), body.wishes.strip()
    row.feedback_at = _now()
    db.commit()
    return _status(row)


class FeedbackOut(BaseModel):
    companyId: int
    companyName: str
    code: str | None
    rating: int | None
    liked: str | None
    bugs: str | None
    wishes: str | None
    submittedAt: datetime | None


# Lecture des retours (console plateforme).
@router.get("/feedback", response_model=list[FeedbackOut])
def list_feedback(db: DbSession, _: Superadmin) -> list[FeedbackOut]:
    rows = db.execute(
        select(BetaAccess, Company.name)
        .join(Company, Company.id == BetaAccess.company_id)
        .where(BetaAccess.feedback_at.is_not(None))
        .order_by(BetaAccess.feedback_at.desc())
    ).all()
    return [
        FeedbackOut(companyId=r.company_id, companyName=name, code=r.code, rating=r.rating,
                    liked=r.liked, bugs=r.bugs, wishes=r.wishes, submittedAt=r.feedback_at)
        for r, name in rows
    ]
