"""Paiement des factures par carte via Stripe Connect (comptes Express).

Chaque artisan relie son propre compte Stripe : le client paie directement l'artisan
(« direct charge » sur le compte connecté), la plateforme ne détient jamais les fonds.
Une commission facultative (STRIPE_CONNECT_FEE_PERCENT) est prélevée par Stripe au passage.
Le webhook Connect enregistre l'encaissement sur la facture.
"""

import logging
import secrets
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

import stripe
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Company, Invoice, InvoicePayment, StripeEvent
from app.services import audit_service

log = logging.getLogger(__name__)

# Montant minimal accepté par Stripe pour un paiement en euros.
MIN_AMOUNT = Decimal("0.50")


def enabled() -> bool:
    return bool(settings.stripe_secret_key and settings.stripe_connect_webhook_secret)


def _key() -> str:
    return settings.stripe_secret_key


def _client() -> stripe.StripeClient:
    return stripe.StripeClient(_key())


def new_token() -> str:
    return secrets.token_urlsafe(32)


def card_payment_available(company: Company) -> bool:
    return settings.environment != "prod" and enabled() and company.stripe_connect_ready and bool(company.stripe_connect_account_id)


def connect_not_enabled(exc: Exception) -> bool:
    """Erreur Stripe levée quand la plateforme n'a pas (encore) activé Connect."""
    message = (getattr(exc, "user_message", None) or str(exc)).lower()
    return "connect" in message and ("signed up" in message or "platform-profile" in message
                                     or "review the responsibilities" in message)


# ─── Onboarding ──────────────────────────────────────────────────────────────

def onboarding_url(db: Session, company: Company, email: str | None) -> str:
    # Accounts v2 : les nouvelles plateformes Connect ne peuvent plus créer de comptes
    # v1 (`type="express"`). Plateforme française : e-mail, nom et identité ne peuvent
    # être transmis que via un jeton de compte, donc Stripe les collecte à l'inscription.
    # Seule la configuration « merchant » : les paiements sont des charges directes.
    client = _client()
    if not company.stripe_connect_account_id:
        account = client.v2.core.accounts.create({
            "identity": {"country": "FR"},
            "dashboard": "express",
            "defaults": {"responsibilities": {"fees_collector": "stripe", "losses_collector": "stripe"}},
            "configuration": {"merchant": {"capabilities": {"card_payments": {"requested": True}}}},
            "metadata": {"company_id": str(company.id)},
        })
        company.stripe_connect_account_id = account.id
        db.commit()
    base = f"{settings.frontend_url.rstrip('/')}/dashboard/settings"
    link = client.v2.core.account_links.create({
        "account": company.stripe_connect_account_id,
        "use_case": {
            "type": "account_onboarding",
            "account_onboarding": {
                "refresh_url": f"{base}?tab=entreprise&stripe=refresh",
                "return_url": f"{base}?tab=entreprise&stripe=retour",
            },
        },
    })
    return link.url


def refresh_status(db: Session, company: Company) -> bool:
    """Relit le compte chez Stripe (au retour de l'onboarding, sans attendre le webhook)."""
    if not company.stripe_connect_account_id:
        return False
    account = stripe.Account.retrieve(company.stripe_connect_account_id, api_key=_key())
    company.stripe_connect_ready = bool(account["charges_enabled"])
    db.commit()
    return company.stripe_connect_ready


def dashboard_url(company: Company) -> str:
    link = stripe.Account.create_login_link(company.stripe_connect_account_id, api_key=_key())
    return link["url"]


# ─── Paiement ────────────────────────────────────────────────────────────────

def amount_due(db: Session, invoice: Invoice) -> Decimal:
    credited = db.scalar(select(func.coalesce(func.sum(Invoice.amount), 0)).where(
        Invoice.credited_invoice_id == invoice.id, Invoice.kind == "credit"
    ))
    paid = db.scalar(select(func.coalesce(func.sum(InvoicePayment.amount), 0)).where(
        InvoicePayment.invoice_id == invoice.id
    ))
    return max(Decimal(0), Decimal(invoice.amount) - Decimal(credited) - Decimal(paid))


def _cents(amount: Decimal) -> int:
    return int((amount * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def checkout_url(invoice: Invoice, company: Company, due: Decimal) -> str:
    cents = _cents(due)
    fee = _cents(due * Decimal(str(settings.stripe_connect_fee_percent)) / 100)
    url = f"{settings.frontend_url.rstrip('/')}/payer/retour"
    intent: dict = {
        "description": f"Facture {invoice.reference}",
        "metadata": {"invoice_id": str(invoice.id), "company_id": str(company.id)},
    }
    if fee > 0:
        intent["application_fee_amount"] = fee
    session = stripe.checkout.Session.create(
        idempotency_key=invoice.checkout_key,
        mode="payment",
        allowed_payment_method_types=["card"],
        line_items=[{
            "quantity": 1,
            "price_data": {
                "currency": "eur", "unit_amount": cents,
                "product_data": {"name": f"Facture {invoice.reference} — {company.name}"},
            },
        }],
        payment_intent_data=intent,
        metadata={"invoice_id": str(invoice.id), "company_id": str(company.id)},
        client_reference_id=str(invoice.id),
        success_url=f"{url}?statut=paye",
        cancel_url=url,
        locale="fr",
        stripe_account=company.stripe_connect_account_id,
        api_key=_key(),
    )
    invoice.checkout_session_id = session["id"]
    return session["url"]


# ─── Webhook Connect ─────────────────────────────────────────────────────────

def parse_event(payload: bytes, signature: str | None):
    if not settings.stripe_connect_webhook_secret:
        raise ValueError("STRIPE_CONNECT_WEBHOOK_SECRET manquant")
    return stripe.Webhook.construct_event(payload, signature or "", settings.stripe_connect_webhook_secret)


def handle_event(db: Session, event) -> None:
    event = event.to_dict() if hasattr(event, "to_dict") else dict(event)
    etype = event["type"]
    obj = event["data"]["object"]
    if etype == "account.updated":
        company = db.scalar(select(Company).where(Company.stripe_connect_account_id == obj["id"]))
        if company is not None:
            company.stripe_connect_ready = bool(obj.get("charges_enabled"))
            db.commit()
        return
    if etype not in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        return
    if obj.get("mode") != "payment" or obj.get("payment_status") != "paid":
        return
    try:
        with db.begin_nested():
            db.add(StripeEvent(id=event["id"], received_at=datetime.now(UTC).replace(tzinfo=None)))
            db.flush()
    except IntegrityError:
        if db.get(StripeEvent, event["id"]) is not None:
            return
        raise
    payment = record_card_payment(
        db, currency=obj.get("currency"), session_id=obj.get("id"),
        account=event.get("account"), metadata=obj.get("metadata") or {},
        payment_intent=obj.get("payment_intent"), amount_cents=obj.get("amount_total") or 0,
    )
    if payment is None:
        log.warning("Connect : événement à rapprocher ou doublon %s", event["id"])
    db.commit()


def record_card_payment(
    db: Session, *, currency: str | None, session_id: str | None, account: str | None, metadata: dict, payment_intent: str | None, amount_cents: int,
) -> InvoicePayment | None:
    """Enregistre l'encaissement d'un paiement par carte (sans commit). Idempotent."""
    from app.api.v1.invoices import _credited_total, _payments, _settle

    try:
        invoice_id, company_id = int(metadata["invoice_id"]), int(metadata["company_id"])
    except (KeyError, ValueError):
        log.warning("Paiement Stripe sans facture : %s", payment_intent)
        return None
    company = db.get(Company, company_id, with_for_update=True)
    # Le paiement doit venir du compte connecté de l'entreprise de la facture.
    if company is None or not account or company.stripe_connect_account_id != account:
        log.warning("Paiement Stripe %s : compte %s inattendu", payment_intent, account)
        return None
    invoice = db.scalar(select(Invoice).where(
        Invoice.id == invoice_id, Invoice.company_id == company.id
    ).with_for_update())
    if invoice is None or invoice.kind == "credit":
        return None
    if payment_intent and db.scalar(select(InvoicePayment.id).where(
        InvoicePayment.stripe_payment_intent == payment_intent
    )):
        return None
    if (currency != "eur" or not payment_intent or not session_id
            or session_id != invoice.checkout_session_id or invoice.status != "issued"
            or amount_cents != invoice.checkout_cents or amount_cents != _cents(amount_due(db, invoice))):
        return None
    amount = (Decimal(amount_cents) / 100).quantize(Decimal("0.01"))
    payments = _payments(db, invoice.id, lock=True)
    payment = InvoicePayment(
        company_id=company.id, invoice_id=invoice.id, amount=amount, paid_on=date.today(),
        method="card", note="Paiement en ligne (Stripe)", stripe_payment_intent=payment_intent,
    )
    db.add(payment)
    payments.append(payment)
    if invoice.status == "issued":
        _settle(invoice, _credited_total(db, invoice.id, lock=True), payments)
    audit_service.record(
        db, company_id=company.id, type_="quote", actor="Paiement en ligne",
        action=f"a reçu un paiement par carte de {amount:.2f} € sur la facture",
        target=invoice.reference,
    )
    return payment
