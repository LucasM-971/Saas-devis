"""Abonnements Stripe : Checkout, portail client et synchronisation par webhook.

Les prix sont retrouvés par lookup_key (quotra_<plan>_<monthly|yearly>) : aucun
identifiant de prix à recopier dans la configuration. Le plan d'une entreprise
n'est modifié que par les webhooks (source de vérité : Stripe).
"""

import logging
import math
import re
from datetime import UTC, datetime

import stripe
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Company, StripeEvent
from app.models.company import LEGACY_PLANS, PLANS
from app.services import audit_service
from app.services.features import DEFAULT_PLAN
from app.services.platform_finance import observe, post_once

log = logging.getLogger(__name__)

INTERVALS = ("monthly", "yearly")
# Statuts où l'abonnement donne accès à l'offre payée.
_ACTIVE_STATUSES = {"active", "trialing", "past_due"}


def enabled() -> bool:
    return bool(settings.stripe_secret_key)


def simulation_enabled() -> bool:
    return not enabled() and (settings.environment != "prod" or settings.stripe_simulation_enabled)


def checkout_pending(company: Company) -> bool:
    if not enabled() or not company.stripe_customer_id:
        return False
    sessions = stripe.checkout.Session.list(
        customer=company.stripe_customer_id, status="open", api_key=_key()
    )
    return any(session.mode == "subscription" for session in sessions.auto_paging_iter())


def subscriptions_closed(company: Company) -> bool:
    if not company.stripe_customer_id and not company.stripe_subscription_id:
        return True
    if not enabled():
        return False
    if company.stripe_customer_id:
        subscriptions = stripe.Subscription.list(customer=company.stripe_customer_id, status="all", api_key=_key())
        return all(sub.status in {"canceled", "incomplete_expired"} for sub in subscriptions.auto_paging_iter())
    subscription = stripe.Subscription.retrieve(company.stripe_subscription_id, api_key=_key())
    return subscription.status in {"canceled", "incomplete_expired"}


def _key() -> str:
    return settings.stripe_secret_key


def lookup_key(plan: str, interval: str) -> str:
    return f"quotra_{plan}_{interval}"


def _price_id(plan: str, interval: str) -> str:
    prices = stripe.Price.list(lookup_keys=[lookup_key(plan, interval)], active=True, api_key=_key())
    if not prices.data:
        raise LookupError(f"Prix Stripe introuvable : {lookup_key(plan, interval)}")
    return prices.data[0].id


def _ensure_customer(db: Session, company: Company, email: str | None) -> str:
    if company.stripe_customer_id:
        return company.stripe_customer_id
    customer = stripe.Customer.create(
        name=company.name,
        email=company.contact_email or email,
        metadata={"company_id": str(company.id)},
        api_key=_key(),
    )
    company.stripe_customer_id = customer.id
    # Conserver le lien avec Stripe même si la création de Checkout échoue.
    db.commit()
    # Le commit a libéré le verrou. La fermeture de l'entreprise utilise le même verrou.
    current = db.get(Company, company.id, with_for_update=True, populate_existing=True)
    if current is None or not current.is_active or current.stripe_customer_id != customer.id:
        raise LookupError("Entreprise indisponible")
    return customer.id


def return_base(origin: str | None) -> str:
    """Origine du dashboard vers laquelle Stripe renvoie après paiement.

    En prod : toujours FRONTEND_URL. Ailleurs (dev, OrbStack, IP du réseau local,
    autre port…) : l'origine de la page qui a lancé le paiement, pour que le retour
    tombe sur le serveur réellement utilisé et non sur un localhost:5173 injoignable.
    """
    fallback = settings.frontend_url.rstrip("/")
    if settings.environment == "prod" or not origin:
        return fallback
    origin = origin.rstrip("/")
    if not re.fullmatch(r"https?://[A-Za-z0-9.\-\[\]:]+", origin):
        return fallback
    return origin


def _return_url(status: str, origin: str | None = None) -> str:
    return f"{return_base(origin)}/dashboard/subscription?checkout={status}"


def _remaining_trial_days(company: Company) -> int:
    """Jours d'essai restants, arrondis au jour supérieur (0 si l'essai est fini)."""
    if company.trial_ends_at is None:
        return 0
    left = (company.trial_ends_at - datetime.now(UTC).replace(tzinfo=None)).total_seconds()
    return math.ceil(left / 86400) if left > 0 else 0


def create_checkout_url(
    db: Session,
    company: Company,
    plan: str,
    interval: str,
    email: str | None,
    origin: str | None = None,
) -> str:
    customer_id = _ensure_customer(db, company, email)
    params: dict = {
        "mode": "subscription",
        "customer": customer_id,
        "client_reference_id": str(company.id),
        "line_items": [{"price": _price_id(plan, interval), "quantity": 1}],
        "subscription_data": {"metadata": {"company_id": str(company.id)}},
        # Stripe remplace {CHECKOUT_SESSION_ID} : la page de retour peut vérifier le paiement.
        "success_url": _return_url("success", origin) + "&session_id={CHECKOUT_SESSION_ID}",
        "cancel_url": _return_url("cancel", origin),
        "allow_promotion_codes": True,
        "billing_address_collection": "required",
        "tax_id_collection": {"enabled": True},
        "customer_update": {"name": "auto", "address": "auto"},
    }
    if settings.stripe_automatic_tax:
        params["automatic_tax"] = {"enabled": True}
    trial_days = _remaining_trial_days(company)
    if trial_days:
        # L'abonnement reprend les jours d'essai restants, sans carte demandée : sans moyen
        # de paiement ajouté d'ici là, Stripe l'annule à la fin (webhook deleted).
        params["subscription_data"]["trial_period_days"] = trial_days
        params["subscription_data"]["trial_settings"] = {
            "end_behavior": {"missing_payment_method": "cancel"}
        }
        params["payment_method_collection"] = "if_required"
    session = stripe.checkout.Session.create(**params, api_key=_key())
    return session.url


def change_subscription_price(
    db: Session, company: Company, plan: str, interval: str
) -> str | None:
    """Abonnement existant : change de prix, prorata facturé et encaissé immédiatement.

    Le changement n'est appliqué par Stripe qu'une fois la facture de prorata payée
    (pending_if_incomplete) : sans paiement, l'abonnement garde son ancien prix et le
    webhook ne change pas le plan. Renvoie l'URL de la facture à régler si le paiement
    demande une action du client (3D Secure, carte refusée), sinon None.
    """
    sub = _as_dict(stripe.Subscription.retrieve(company.stripe_subscription_id, api_key=_key()))
    if sub.get("cancel_at_period_end"):
        # Paramètre incompatible avec une mise à jour en attente de paiement : à part.
        stripe.Subscription.modify(sub["id"], cancel_at_period_end=False, api_key=_key())
    item_id = sub["items"]["data"][0]["id"]
    updated = stripe.Subscription.modify(
        sub["id"],
        items=[{"id": item_id, "price": _price_id(plan, interval)}],
        proration_behavior="always_invoice",
        payment_behavior="pending_if_incomplete",
        expand=["latest_invoice"],
        api_key=_key(),
    )
    updated = _as_dict(updated)
    if not updated.get("pending_update"):
        # Prorata payé : l'offre change tout de suite, sans attendre le webhook
        # (absent en local, parfois en retard en prod ; il repassera sans effet).
        _sync_subscription(db, updated, deleted=False)
        return None
    invoice = updated.get("latest_invoice")
    return invoice.get("hosted_invoice_url") if isinstance(invoice, dict) else None


def confirm_checkout(db: Session, company: Company, session_id: str) -> bool:
    """Retour de Checkout : synchronise l'abonnement sans attendre le webhook.

    Renvoie True si l'abonnement est actif. Lève LookupError si la session
    n'appartient pas à l'entreprise.
    """
    session = _as_dict(
        stripe.checkout.Session.retrieve(session_id, expand=["subscription"], api_key=_key())
    )
    if session.get("client_reference_id") != str(company.id):
        raise LookupError("Session Stripe d'une autre entreprise")
    sub = session.get("subscription")
    if session.get("status") != "complete" or not isinstance(sub, dict):
        return False
    _sync_subscription(db, sub, deleted=False)
    return sub.get("status") in _ACTIVE_STATUSES


def has_live_subscription(company: Company) -> bool:
    if not company.stripe_subscription_id:
        return False
    sub = stripe.Subscription.retrieve(company.stripe_subscription_id, api_key=_key())
    return sub.status in _ACTIVE_STATUSES


def create_portal_url(company: Company, origin: str | None = None) -> str:
    session = stripe.billing_portal.Session.create(
        customer=company.stripe_customer_id,
        return_url=_return_url("portal", origin),
        api_key=_key(),
    )
    return session.url


# ─── Webhooks ────────────────────────────────────────────────────────────────


def parse_event(payload: bytes, signature: str | None):
    """Vérifie la signature ; lève ValueError / SignatureVerificationError sinon."""
    if not settings.stripe_webhook_secret:
        raise ValueError("STRIPE_WEBHOOK_SECRET manquant")
    try:
        return stripe.Webhook.construct_event(payload, signature or "", settings.stripe_webhook_secret)
    except stripe.SignatureVerificationError:
        if (settings.environment != "dev" or not settings.stripe_secret_key.startswith("sk_test_")
                or not settings.local_stripe_cli_secret):
            raise
        event = stripe.Webhook.construct_event(payload, signature or "", settings.local_stripe_cli_secret)
        if _as_dict(event).get("livemode") is not False:
            raise ValueError("Événement de test requis")
        return event


def _company_for(db: Session, metadata: dict | None, customer_id: str | None) -> Company | None:
    company_id = (metadata or {}).get("company_id")
    if company_id and str(company_id).isdigit():
        company = db.get(Company, int(company_id))
        if company is not None:
            if not company.stripe_customer_id or not customer_id or company.stripe_customer_id == customer_id:
                return company
    if customer_id:
        return db.scalar(select(Company).where(Company.stripe_customer_id == customer_id))
    return None


def _plan_of(subscription) -> str | None:
    items = subscription["items"]["data"]
    if not items:
        return None
    price = items[0]["price"]
    plan = (price.get("metadata") or {}).get("plan")
    if plan not in PLANS and plan not in LEGACY_PLANS:
        key = price.get("lookup_key") or ""
        known = (*PLANS, *LEGACY_PLANS)
        plan = next((p for p in known if key.startswith(f"quotra_{p}_")), None)
    return LEGACY_PLANS.get(plan, plan)


def _sync_subscription(db: Session, subscription, deleted: bool, *, commit: bool = True) -> None:
    candidate = _company_for(db, subscription.get("metadata"), subscription.get("customer"))
    company = db.get(Company, candidate.id, with_for_update=True, populate_existing=True) if candidate else None
    if company is None:
        log.warning("Webhook Stripe : entreprise introuvable pour %s", subscription.get("id"))
        return
    # Ignore les événements d'un ancien abonnement remplacé.
    if company.stripe_subscription_id and company.stripe_subscription_id != subscription["id"]:
        if deleted or subscription.get("status") not in _ACTIVE_STATUSES:
            return
        # Un événement retardé ne doit pas remplacer l'abonnement encore en cours.
        current = _as_dict(stripe.Subscription.retrieve(company.stripe_subscription_id, api_key=_key()))
        if current.get("status") in _ACTIVE_STATUSES:
            return
    company.stripe_customer_id = company.stripe_customer_id or subscription.get("customer")
    observe(db, company, None if deleted else subscription.get("status"))
    company.subscription_status = None if deleted else subscription.get("status")
    # Essai Stripe en cours : sa date de fin fait foi (jamais prolongée au-delà par l'app).
    trial_end = subscription.get("trial_end")
    if not deleted and subscription.get("status") == "trialing" and trial_end:
        company.trial_ends_at = datetime.fromtimestamp(trial_end, UTC).replace(tzinfo=None)

    if deleted or subscription.get("status") not in _ACTIVE_STATUSES:
        new_plan = DEFAULT_PLAN
        if deleted:
            company.stripe_subscription_id = None
    else:
        company.stripe_subscription_id = subscription["id"]
        new_plan = _plan_of(subscription) or company.plan

    if new_plan != company.plan:
        company.plan = new_plan
        audit_service.record(
            db, company_id=company.id, type_="pricing",
            action="a changé l'abonnement (Stripe)", target=new_plan, actor="Stripe",
        )
    if commit:
        db.commit()


def _as_dict(obj) -> dict:
    # Les objets stripe-python récents ne sont plus des dict : on travaille sur du JSON brut.
    return obj.to_dict() if hasattr(obj, "to_dict") else obj


def handle_event(db: Session, event) -> None:
    event = _as_dict(event)
    obj = event["data"]["object"]
    etype = event["type"]
    if etype not in (
        "invoice.payment_succeeded", "charge.refunded", "refund.updated",
        "checkout.session.completed", "customer.subscription.created",
        "customer.subscription.updated", "customer.subscription.deleted",
    ):
        return
    if etype == "checkout.session.completed" and obj.get("mode") != "subscription":
        return
    event_id = event["id"]
    try:
        with db.begin_nested():
            db.add(StripeEvent(id=event_id, received_at=datetime.now(UTC).replace(tzinfo=None)))
            db.flush()
    except IntegrityError:
        if db.get(StripeEvent, event_id) is not None:
            return
        raise

    if etype in ("invoice.payment_succeeded", "charge.refunded", "refund.updated"):
        _cash_event(db, event, obj)
        db.commit()
        return

    if etype == "checkout.session.completed" and obj.get("mode") == "subscription":
        candidate = _company_for(db, {"company_id": obj.get("client_reference_id")}, obj.get("customer"))
        subscription_id = obj["subscription"]
    else:
        candidate = _company_for(db, obj.get("metadata"), obj.get("customer"))
        subscription_id = obj["id"]
    # Sérialise la relecture Stripe et la projection locale pour une entreprise.
    if candidate is not None:
        db.get(Company, candidate.id, with_for_update=True)
    try:
        sub = _as_dict(stripe.Subscription.retrieve(subscription_id, api_key=_key()))
    except stripe.InvalidRequestError as exc:
        if etype != "customer.subscription.deleted" or exc.code != "resource_missing":
            raise
        sub = obj
    _sync_subscription(db, sub, deleted=sub.get("status") == "canceled", commit=False)
    db.commit()


def _refund_invoice(charge):
    invoice_id = charge.get("invoice")
    if not invoice_id and charge.get("payment_intent"):
        matches = _as_dict(stripe.InvoicePayment.list(
            payment={"type": "payment_intent", "payment_intent": charge["payment_intent"]},
            limit=2, api_key=_key(),
        ))["data"]
        if len(matches) == 1:
            invoice_id = matches[0]["invoice"]
    if invoice_id:
        return _as_dict(stripe.Invoice.retrieve(invoice_id, api_key=_key()))
    return {}


def _cash_event(db, event, obj):
    """Seulement les abonnements de la plateforme, jamais les factures Connect."""
    if event.get("account") or obj.get("currency") != "eur":
        return
    if event["type"] == "refund.updated":
        if obj.get("status") != "succeeded" or not obj.get("charge"):
            return
        charge = _as_dict(stripe.Charge.retrieve(obj["charge"], api_key=_key()))
        obj = {**charge, "refunds": {"data": [obj]}}
    if not obj.get("customer"):
        return
    refund = event["type"] != "invoice.payment_succeeded"
    invoice = _refund_invoice(obj) if refund else obj
    details = (invoice.get("parent") or {}).get("subscription_details") or invoice.get("subscription_details") or {}
    if not (invoice.get("subscription") or details.get("subscription")):
        return
    company = _company_for(db, details.get("metadata"), obj["customer"])
    if company is None:
        log.warning("Abonnement Stripe sans entreprise, événement %s", event["id"])
        return
    amount = invoice.get("amount_paid") or 0
    if amount <= 0:
        return
    taxes = invoice.get("total_taxes") or invoice.get("total_tax_amounts") or []
    tax = sum(t["amount"] for t in taxes if t.get("taxability_reason") != "reverse_charge") if taxes else invoice.get("tax") or 0
    tax = max(0, min(amount, tax))
    if refund:
        refunds = obj.get("refunds")
        if not refunds or refunds.get("has_more"):
            items = (_as_dict(r) for r in stripe.Refund.list(charge=obj["id"], api_key=_key()).auto_paging_iter())
        else:
            items = refunds["data"]
    else:
        paid = (invoice.get("status_transitions") or {}).get("paid_at") or event.get("created")
        items = [{"id": invoice["id"], "amount": amount, "created": paid, "status": "succeeded"}]
    for item in items:
        if item.get("status") != "succeeded" or item["amount"] <= 0:
            continue
        post_once(db, "stripe:" + item["id"], source="stripe", company_id=company.id,
                  kind="expense" if refund else "income",
                  category="Remboursements" if refund else "Abonnements",
                  label=("Remboursement Stripe · " if refund else "Abonnement Stripe · ") + company.name[:130],
                  reference=item["id"][:100], amount_cents=item["amount"],
                  vat_cents=(tax * item["amount"] + amount // 2) // amount,
                  booked_on=datetime.fromtimestamp(item["created"], UTC).date())
