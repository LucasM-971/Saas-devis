import re
from itertools import pairwise

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.content_guard import check_company_name


class QuoteReminderStep(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    days: int = Field(strict=True, ge=1, le=90)
    subject: str = Field(min_length=1, max_length=150, pattern=r"^[^\r\n]+$")
    message: str = Field(min_length=1, max_length=3000)

    @field_validator("subject", "message")
    @classmethod
    def placeholders(cls, value: str) -> str:
        if re.search(r"[{}]", re.sub(r"\{(client|entreprise|reference|validite)\}", "", value)):
            raise ValueError("Variable inconnue")
        return value


def default_steps():
    return [
        QuoteReminderStep(days=3, subject="Votre devis {reference}",
            message="Bonjour {client},\n\nAvez-vous bien reçu notre devis {reference} ? Vous pouvez répondre à cet e-mail pour toute question.\n\n{entreprise}"),
        QuoteReminderStep(days=10, subject="Une question sur le devis {reference} ?",
            message="Bonjour {client},\n\nNotre devis {reference} est valable jusqu’au {validite}. Souhaitez-vous en discuter ?\n\n{entreprise}"),
    ]


# Schémas alignés sur le type Company du front (camelCase, TVA en ratio 0..1).


class CompanyDetailOut(BaseModel):
    id: str
    publicId: str
    name: str
    siret: str | None = None
    address: str | None = None
    contactEmail: str | None = None
    contactPhone: str | None = None
    defaultVatRate: float = 0.2
    metier: str | None = None  # métier principal
    metiers: list[str] = []
    customActivity: str | None = None
    plan: str = "gratuit"
    # Mentions légales françaises (affichées sur les devis).
    legalForm: str | None = None
    shareCapital: str | None = None
    rcsRm: str | None = None
    apeCode: str | None = None
    vatNumber: str | None = None
    vatExempt: bool = False
    quoteReplyTracking: bool = False
    quoteReminders: bool = False
    quoteReminderSteps: list[QuoteReminderStep] = Field(default_factory=default_steps)
    invoiceReminders: bool = False
    reminderPenalties: bool = False
    insuranceName: str | None = None
    insuranceContract: str | None = None
    insuranceCoverage: str | None = None
    mediatorName: str | None = None
    mediatorUrl: str | None = None
    # Paiement des factures par les clients.
    paymentMethods: list[str] = []
    bankHolder: str | None = None
    iban: str | None = None
    bic: str | None = None
    checkPayableTo: str | None = None
    paymentLinkUrl: str | None = None
    paymentInstructions: str | None = None


# Longueurs alignées sur les colonnes
class CompanyUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    _name_guard = field_validator("name")(check_company_name)
    siret: str | None = Field(default=None, max_length=20)
    address: str | None = Field(default=None, max_length=255)
    contactEmail: str | None = Field(default=None, max_length=255)
    contactPhone: str | None = Field(default=None, max_length=30)
    defaultVatRate: float | None = Field(default=None, ge=0, le=1)
    metier: str | None = Field(default=None, max_length=30)
    metiers: list[str] | None = Field(default=None, max_length=6)
    customActivity: str | None = Field(default=None, max_length=120)
    # Mentions légales françaises (facultatives, mise à jour partielle).
    legalForm: str | None = Field(default=None, max_length=60)
    shareCapital: str | None = Field(default=None, max_length=40)
    rcsRm: str | None = Field(default=None, max_length=120)
    apeCode: str | None = Field(default=None, max_length=10)
    vatNumber: str | None = Field(default=None, max_length=30)
    vatExempt: bool | None = None
    quoteReminders: bool | None = Field(default=None, strict=True)
    quoteReminderSteps: list[QuoteReminderStep] | None = Field(default=None, min_length=1, max_length=3)

    @field_validator("quoteReminderSteps")
    @classmethod
    def ordered_steps(cls, steps):
        if steps and any(a.days >= b.days for a, b in pairwise(steps)):
            raise ValueError("Délais strictement croissants requis")
        return steps

    invoiceReminders: bool | None = None
    reminderPenalties: bool | None = None
    insuranceName: str | None = Field(default=None, max_length=120)
    insuranceContract: str | None = Field(default=None, max_length=80)
    insuranceCoverage: str | None = Field(default=None, max_length=160)
    mediatorName: str | None = Field(default=None, max_length=120)
    mediatorUrl: str | None = Field(default=None, max_length=255)
    # Paiement des factures (vide → effacé).
    paymentMethods: list[str] | None = Field(default=None, max_length=5)
    bankHolder: str | None = Field(default=None, max_length=120)
    iban: str | None = Field(default=None, max_length=42)  # espaces tolérés
    bic: str | None = Field(default=None, max_length=11)
    checkPayableTo: str | None = Field(default=None, max_length=120)
    paymentLinkUrl: str | None = Field(default=None, max_length=255)
    paymentInstructions: str | None = Field(default=None, max_length=255)
    paymentPassword: str | None = Field(default=None, max_length=128)


class CompanyCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    _name_guard = field_validator("name")(check_company_name)
    siret: str | None = Field(default=None, max_length=20)
    address: str | None = Field(default=None, max_length=255)
    contactEmail: str | None = Field(default=None, max_length=255)
    contactPhone: str | None = Field(default=None, max_length=30)
    metier: str | None = Field(default=None, max_length=30)
