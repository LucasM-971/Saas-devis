from datetime import UTC, datetime, timedelta
from decimal import Decimal

from sqlalchemy import CHAR, JSON, Enum, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.field_crypto import EncryptedString
from app.database import Base
from app.models.base import IdMixin, TimestampMixin

# Offres d'abonnement ; payées via Stripe quand STRIPE_SECRET_KEY est défini.
PLANS = ("gratuit", "essentiel", "pro")
# Offres payantes (souscrites via Stripe) ; "gratuit" ne demande aucun abonnement.
PAID_PLANS = ("essentiel", "pro")
# Ancienne offre fusionnée dans Pro : ses abonnements Stripe restent rattachés à Pro.
LEGACY_PLANS = {"entreprise": "pro"}

# Essai gratuit offert à chaque nouvel espace entreprise, sans moyen de paiement.
TRIAL_DAYS = 14


def trial_end_from_now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None) + timedelta(days=TRIAL_DAYS)


class Company(IdMixin, TimestampMixin, Base):
    __tablename__ = "companies"

    public_id: Mapped[str] = mapped_column(CHAR(36), unique=True)
    name: Mapped[str] = mapped_column(String(150))
    slug: Mapped[str] = mapped_column(String(150), unique=True)
    siret: Mapped[str | None] = mapped_column(String(20))
    address: Mapped[str | None] = mapped_column(String(255))
    contact_email: Mapped[str | None] = mapped_column(String(255))
    contact_phone: Mapped[str | None] = mapped_column(String(30))
    # TVA par défaut en ratio (0.200 = 20 %), alignée sur le front.
    default_vat_rate: Mapped[Decimal] = mapped_column(Numeric(4, 3), default=Decimal("0.200"))
    # Métiers du bâtiment, séparés par des virgules ; le premier est le principal.
    metier: Mapped[str | None] = mapped_column(String(120))
    custom_activity: Mapped[str | None] = mapped_column(String(120))
    plan: Mapped[str] = mapped_column(Enum(*PLANS), default="gratuit")
    is_active: Mapped[bool] = mapped_column(default=True)
    # Abonnement Stripe (renseignés par le Checkout et les webhooks).
    stripe_customer_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    stripe_subscription_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    # Statut Stripe de l'abonnement (trialing, active, past_due, unpaid…), null sans abonnement.
    subscription_status: Mapped[str | None] = mapped_column(String(30))
    # Fin de l'essai gratuit (UTC naïf) : création + 14 jours, puis fin d'essai Stripe.
    trial_ends_at: Mapped[datetime | None] = mapped_column(default=trial_end_from_now)

    # ── Mentions légales (facultatives) ──
    legal_form: Mapped[str | None] = mapped_column(String(60))  # SARL, SASU, auto-entrepreneur…
    share_capital: Mapped[str | None] = mapped_column(String(40))  # capital social (ex. « 5 000 € »)
    rcs_rm: Mapped[str | None] = mapped_column(String(120))  # immatriculation RCS ou RM (+ ville)
    ape_code: Mapped[str | None] = mapped_column(String(10))  # code APE / NAF
    vat_number: Mapped[str | None] = mapped_column(String(30))  # n° TVA intracommunautaire
    # Franchise en base de TVA (art. 293 B du CGI)
    vat_exempt: Mapped[bool] = mapped_column(default=False)
    # Relances automatiques par e-mail des factures en retard (opt-in).
    quote_reminders: Mapped[bool] = mapped_column(default=False)
    quote_reminder_steps: Mapped[list[dict] | None] = mapped_column(JSON)
    invoice_reminders: Mapped[bool] = mapped_column(default=False)
    # Relances : chiffrer les pénalités de retard (C. com. L441-10) dans l'e-mail.
    reminder_penalties: Mapped[bool] = mapped_column(default=False)
    # Paiement des factures par carte : compte Stripe Connect (Express) de l'artisan.
    stripe_connect_account_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    stripe_connect_ready: Mapped[bool] = mapped_column(default=False)  # paiements activés
    # Assurance décennale (obligatoire pour les métiers du bâtiment, loi n° 2014-344).
    insurance_name: Mapped[str | None] = mapped_column(String(120))  # assureur
    insurance_contract: Mapped[str | None] = mapped_column(String(80))  # n° de contrat / police
    insurance_coverage: Mapped[str | None] = mapped_column(String(160))  # couverture géographique
    # Médiateur de la consommation (obligatoire en B2C, art. L612-1 code de la conso).
    mediator_name: Mapped[str | None] = mapped_column(String(120))
    mediator_url: Mapped[str | None] = mapped_column(String(255))

    # ── Paiement des factures par les clients (paramétré par l'entreprise) ──
    # Moyens acceptés, séparés par des virgules (voir app.services.payment_info.PAYMENT_METHODS).
    payment_methods: Mapped[str | None] = mapped_column(String(80))
    bank_holder: Mapped[str | None] = mapped_column(String(120))  # titulaire du compte
    # Chiffrés en base (voir app.core.field_crypto)
    iban: Mapped[str | None] = mapped_column(EncryptedString())
    bic: Mapped[str | None] = mapped_column(EncryptedString())
    check_payable_to: Mapped[str | None] = mapped_column(String(120))  # ordre des chèques
    payment_link_url: Mapped[str | None] = mapped_column(String(255))  # lien de paiement en ligne
    payment_instructions: Mapped[str | None] = mapped_column(String(255))  # consignes libres
