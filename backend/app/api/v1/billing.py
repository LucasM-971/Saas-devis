import logging
from datetime import UTC, datetime

import stripe
from fastapi import APIRouter, Header, HTTPException, Request, status
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from app.api.deps import ActiveMembership, CurrentUser, DbSession
from app.models import Company
from app.models.company import PAID_PLANS, PLANS
from app.services import access, audit_service, stripe_billing
from app.services.features import (
    PLAN_PRICES,
    monthly_quote_limit,
    plan_features,
    seat_limit,
    zone_limit,
)
from app.services.quota import quote_quota

log = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/billing", tags=["billing"])


class QuoteQuotaOut(BaseModel):
    used: int
    limit: int | None  # null = illimité


class PlanOut(BaseModel):
    plan: str
    features: dict[str, bool]
    quoteQuota: QuoteQuotaOut
    onlinePayment: bool  # paiement Stripe actif (sinon changement simulé)
    simulationAvailable: bool
    hasSubscription: bool
    access: bool  # False : essai terminé sans abonnement → lecture seule
    trialEndsAt: datetime | None  # fin de l'essai en cours (UTC), null hors essai


class CheckoutIn(BaseModel):
    plan: str
    interval: str = "monthly"


class RedirectOut(BaseModel):
    url: str | None  # null = abonnement modifié sans redirection


class CheckoutConfirmIn(BaseModel):
    sessionId: str | None = None


class CheckoutConfirmOut(BaseModel):
    status: str  # "complete" | "pending"
    plan: PlanOut


class PlanChangeIn(BaseModel):
    plan: str


class PublicPlanOut(BaseModel):
    id: str
    name: str
    tagline: str
    features: list[str]  # libellés affichables (dérivés des drapeaux réels)
    quoteLimit: int | None  # devis / mois ; null = illimité
    priceMonthly: int  # € HT / mois, sans engagement
    priceYearly: int  # € HT / mois, facturé à l'année
    featured: bool


# Habillage marketing des plans ; les capacités viennent de features.py.
_PLAN_MARKETING: dict[str, dict] = {
    "gratuit": {"name": "Gratuit", "tagline": "Pour essayer sans engagement", "featured": False},
    "essentiel": {"name": "Essentiel", "tagline": "Pour l'artisan qui se lance", "featured": False},
    "pro": {"name": "Pro", "tagline": "Pour la plupart des artisans", "featured": True},
}


def _plan_feature_labels(plan: str) -> list[str]:
    flags = plan_features(plan)
    limit = monthly_quote_limit(plan)
    labels = [
        "Devis illimités" if limit is None else f"Jusqu'à {limit} devis / mois",
        "Assistant IA : widget + lien de chat hébergé",
        "Zones d'intervention illimitées"
        if zone_limit(plan) is None
        else "1 zone d'intervention"
        if zone_limit(plan) == 1
        else f"Jusqu'à {zone_limit(plan)} zones d'intervention",
        "1 utilisateur" if seat_limit(plan) == 1 else f"Jusqu'à {seat_limit(plan)} utilisateurs",
    ]
    if plan != "gratuit":
        labels.append("Factures et relances automatiques")
    if flags.get("internal_assistant"):
        labels.append("Assistant interne avec Claude Haiku 5.5")
    if flags.get("white_label"):
        labels.append("Widget sans la mention Quottra")
    if flags.get("quote_customization"):
        labels.append("Personnalisation du modèle de devis")
    if flags.get("multi_company"):
        labels.append("Plusieurs espaces entreprise")
    if plan == "pro":
        labels.append("Support prioritaire")
    return labels


# Catalogue public des offres (landing).
@router.get("/plans", response_model=list[PublicPlanOut])
def list_plans() -> list[PublicPlanOut]:
    return [
        PublicPlanOut(
            id=plan,
            features=_plan_feature_labels(plan),
            quoteLimit=monthly_quote_limit(plan),
            priceMonthly=PLAN_PRICES[plan]["monthly"],
            priceYearly=PLAN_PRICES[plan]["yearly"],
            **_PLAN_MARKETING[plan],
        )
        for plan in PLANS
    ]


def _plan_out(db: DbSession, company: Company) -> PlanOut:
    quota = quote_quota(db, company.id, company.plan)
    trial_end = access.trial_end(company) if stripe_billing.enabled() else None
    return PlanOut(
        plan=company.plan,
        features={**plan_features(company.plan), "internal_assistant": access.internal_assistant_allowed(db, company)},
        quoteQuota=QuoteQuotaOut(used=quota.used, limit=quota.limit),
        onlinePayment=stripe_billing.enabled(),
        simulationAvailable=stripe_billing.simulation_enabled(),
        hasSubscription=bool(company.stripe_subscription_id),
        access=access.has_access(db, company),
        # Stocké en UTC naïf : on renvoie un horodatage explicite (suffixe Z).
        trialEndsAt=trial_end.replace(tzinfo=UTC) if trial_end else None,
    )


def _owner_company(db: DbSession, membership: ActiveMembership) -> Company:
    if membership.role != "owner":
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Seul le propriétaire peut changer d'abonnement"
        )
    company = db.get(Company, membership.company_id, with_for_update=True, populate_existing=True)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    return company


# Plan courant + drapeaux de fonctionnalités + quota de devis du mois.
@router.get("/plan", response_model=PlanOut)
def get_plan(db: DbSession, membership: ActiveMembership) -> PlanOut:
    company = db.get(Company, membership.company_id)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    return _plan_out(db, company)


# Changement de plan simulé, seulement sans Stripe (dev, tests). Réservé à l'owner.
@router.post("/plan", response_model=PlanOut)
def change_plan(payload: PlanChangeIn, db: DbSession, membership: ActiveMembership) -> PlanOut:
    company = _owner_company(db, membership)
    if stripe_billing.enabled():
        raise HTTPException(status.HTTP_409_CONFLICT, "Passer par le paiement en ligne")
    if not stripe_billing.simulation_enabled():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Le changement d'offre est indisponible")
    if payload.plan not in PLANS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Plan inconnu")
    company.plan = payload.plan
    audit_service.record(
        db, company_id=company.id, type_="pricing",
        action="a changé l'abonnement",
        target=_PLAN_MARKETING[payload.plan]["name"],
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(company)
    return _plan_out(db, company)


def _require_stripe() -> None:
    if not stripe_billing.enabled():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Paiement en ligne non configuré")


# Souscription ou changement d'offre payant. Sans abonnement : URL Stripe Checkout ;
# avec abonnement actif : prorata encaissé immédiatement, l'offre change une fois payée.
@router.post("/checkout", response_model=RedirectOut)
def checkout(
    payload: CheckoutIn,
    db: DbSession,
    membership: ActiveMembership,
    user: CurrentUser,
    origin: str | None = Header(None),
) -> RedirectOut:
    _require_stripe()
    company = _owner_company(db, membership)
    if payload.plan not in PAID_PLANS or payload.interval not in stripe_billing.INTERVALS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Offre inconnue")
    try:
        if stripe_billing.has_live_subscription(company):
            # Prorata encaissé tout de suite ; URL de facture si le paiement reste à régler.
            url = stripe_billing.change_subscription_price(
                db, company, payload.plan, payload.interval
            )
            return RedirectOut(url=url)
        url = stripe_billing.create_checkout_url(
            db, company, payload.plan, payload.interval, user.email, origin
        )
    except (stripe.StripeError, LookupError):
        log.exception("Stripe : échec du checkout (entreprise %s)", company.id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Paiement indisponible") from None
    return RedirectOut(url=url)


# Retour de Stripe Checkout : confirme le paiement et active l'offre sans attendre
# le webhook (qui reste la source de vérité et repassera de toute façon).
@router.post("/checkout/confirm", response_model=CheckoutConfirmOut)
def confirm_checkout(
    payload: CheckoutConfirmIn, db: DbSession, membership: ActiveMembership
) -> CheckoutConfirmOut:
    _require_stripe()
    company = db.get(Company, membership.company_id, with_for_update=True, populate_existing=True)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    if payload.sessionId:
        try:
            stripe_billing.confirm_checkout(db, company, payload.sessionId)
        except LookupError:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Paiement introuvable") from None
        except stripe.StripeError:
            log.exception("Stripe : échec de la confirmation (entreprise %s)", company.id)
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Paiement indisponible") from None
        db.refresh(company)
    done = bool(company.stripe_subscription_id)
    return CheckoutConfirmOut(status="complete" if done else "pending", plan=_plan_out(db, company))


# Portail client Stripe : factures, moyen de paiement, résiliation.
@router.post("/portal", response_model=RedirectOut)
def portal(
    db: DbSession, membership: ActiveMembership, origin: str | None = Header(None)
) -> RedirectOut:
    _require_stripe()
    company = _owner_company(db, membership)
    if not company.stripe_customer_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Aucun abonnement")
    try:
        return RedirectOut(url=stripe_billing.create_portal_url(company, origin))
    except stripe.StripeError:
        log.exception("Stripe : échec du portail (entreprise %s)", company.id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Paiement indisponible") from None


# Webhook Stripe (public, authentifié par signature).
@router.post("/webhook", include_in_schema=False)
async def webhook(
    request: Request, db: DbSession, stripe_signature: str | None = Header(None)
) -> dict[str, bool]:
    _require_stripe()
    payload = await request.body()
    try:
        event = stripe_billing.parse_event(payload, stripe_signature)
    except (ValueError, stripe.SignatureVerificationError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Signature invalide") from None
    await run_in_threadpool(stripe_billing.handle_event, db, event)
    return {"received": True}
