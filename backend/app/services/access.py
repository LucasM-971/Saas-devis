"""Accès au service : essai gratuit en cours ou abonnement Stripe valide.

Sans l'un ni l'autre, l'entreprise passe en lecture seule (le tableau de bord
reste consultable) et son assistant public est désactivé. Sans Stripe configuré
(dev, tests), l'accès n'est jamais restreint.
"""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, aliased

from app.models import Company, Membership
from app.services import stripe_billing
from app.services.features import has_feature, plans_with

# Statuts Stripe qui donnent accès (past_due : Stripe retente encore le paiement).
ACCESS_STATUSES = frozenset({"trialing", "active", "past_due"})
# Statuts d'un abonnement payant : l'essai ne s'affiche plus.
PAID_STATUSES = frozenset({"active", "past_due"})


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def trial_end(company: Company) -> datetime | None:
    """Fin de l'essai en cours, ou None si l'essai est fini ou converti en abonnement payé."""
    if company.subscription_status in PAID_STATUSES:
        return None
    if company.trial_ends_at is None or company.trial_ends_at <= _now():
        return None
    return company.trial_ends_at


def _covered_by_multi_company_plan(
    db: Session, company: Company, feature: str | None = None
) -> bool:
    """Espace supplémentaire d'un propriétaire abonné à une offre multi-entreprises.

    Avec `feature`, l'offre qui couvre l'espace doit aussi inclure cette fonction.
    """
    mine, theirs = aliased(Membership), aliased(Membership)
    covering = db.scalar(
        select(Company.id)
        .join(theirs, theirs.company_id == Company.id)
        .join(mine, (mine.user_id == theirs.user_id) & (mine.role == "owner"))
        .where(
            mine.company_id == company.id,
            mine.status == "active",
            theirs.role == "owner",
            theirs.status == "active",
            Company.id != company.id,
            Company.is_active.is_(True),
            Company.subscription_status.in_(ACCESS_STATUSES),
            Company.plan.in_(plans_with("multi_company")),
            *([Company.plan.in_(plans_with(feature))] if feature else []),
        )
        .limit(1)
    )
    return covering is not None


def has_access(db: Session, company: Company) -> bool:
    if not stripe_billing.enabled():
        return True
    # L'offre gratuite ne demande aucun abonnement.
    if company.plan == "gratuit":
        return True
    if company.subscription_status in ACCESS_STATUSES:
        return True
    if company.trial_ends_at is not None and company.trial_ends_at > _now():
        return True
    return _covered_by_multi_company_plan(db, company)


def internal_assistant_allowed(db: Session, company: Company) -> bool:
    """Offre Pro payée ou en essai, ou espace couvert par l'offre Pro d'un autre espace."""
    if stripe_billing.simulation_enabled():
        return has_feature(company.plan, "internal_assistant")
    if has_feature(company.plan, "internal_assistant") and (
        company.subscription_status in ACCESS_STATUSES
        or (company.trial_ends_at is not None and company.trial_ends_at > _now())
    ):
        return True
    return _covered_by_multi_company_plan(db, company, "internal_assistant")
