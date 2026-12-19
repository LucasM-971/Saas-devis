from datetime import date
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.core.content_guard import check_no_url
from app.schemas.quote_template import QuoteTemplateIn

# Schémas alignés sur les types du front (camelCase, statuts FR, TVA en ratio 0..1).

# Doit correspondre à app.models.base.UNITS
Unit = Literal["m2", "ml", "m3", "unit", "hour", "flat"]


class QuoteLineIn(BaseModel):
    # Colonne String(200) : au-delà, l'écriture échouerait en DataError (500).
    label: str = Field(max_length=200)
    # allow_inf_nan=False : NaN/Infinity casseraient les totaux stockés en Decimal.
    quantity: float = Field(ge=0, allow_inf_nan=False)
    unitPrice: float = Field(ge=0, allow_inf_nan=False)
    unit: Unit = "unit"
    # TVA propre à la ligne (ratio 0..1) ; absent = TVA du devis.
    vatRate: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)


class QuoteLineOut(BaseModel):
    id: str
    label: str
    quantity: float
    unitPrice: float
    unit: str
    vatRate: float | None = None


Offer = Literal["economy", "standard", "premium"]


class QuoteOptions(BaseModel):
    materialsCost: float | None = Field(default=None, ge=0, lt=10**10)
    laborCost: float | None = Field(default=None, ge=0, lt=10**10)
    economyLines: list[QuoteLineIn] | None = Field(default=None, min_length=1, max_length=500)
    premiumLines: list[QuoteLineIn] | None = Field(default=None, min_length=1, max_length=500)


class QuoteCreate(QuoteOptions):
    @model_validator(mode="after")
    def check_offers(self):
        if self.economyLines is None and self.premiumLines is None:
            return self
        if not (self.economyLines and self.lines and self.premiumLines):
            raise ValueError("Les trois formules doivent contenir des prestations.")
        for lines in (self.economyLines, self.lines, self.premiumLines):
            if any(not line.label.strip() or not 0 < line.quantity < 10**9
                   or line.unitPrice >= 10**10 for line in lines):
                raise ValueError("Vérifiez les lignes de chaque formule.")
            if sum(line.quantity * line.unitPrice for line in lines) >= 5_000_000_000:
                raise ValueError("Montant trop élevé.")
        return self

    clientName: str = Field(min_length=1, max_length=200)
    # EmailStr : l'adresse part telle quelle en en-tête SMTP « To ».
    clientEmail: EmailStr | None = Field(default=None, max_length=255)
    vatRate: float = Field(default=0.2, ge=0, le=1, allow_inf_nan=False)
    # Remise globale : 'percent' (valeur en %) ou 'amount' (valeur en €).
    discountType: str | None = Field(default=None, pattern="^(percent|amount)$")
    discountValue: float = Field(default=0, ge=0, allow_inf_nan=False)
    notes: str | None = None
    _notes_guard = field_validator("notes")(check_no_url)
    clientAddress: str | None = Field(default=None, max_length=255)
    siteAddress: str | None = Field(default=None, max_length=255)
    validUntil: date | None = None
    executionDelay: str | None = Field(default=None, max_length=160)
    paymentTerms: str | None = Field(default=None, max_length=255)
    lines: list[QuoteLineIn]

    # Le front envoie "" quand le champ e-mail est vide : on le traite comme absent.
    @field_validator("clientEmail", mode="before")
    @classmethod
    def _empty_email_is_none(cls, v: object) -> object:
        return None if v == "" else v


class QuotePreview(QuoteCreate):
    quoteId: int | None = Field(default=None, gt=0)
    template: QuoteTemplateIn | None = None
    lines: list[QuoteLineIn] = Field(max_length=500)


class QuoteOut(QuoteOptions):
    selectedOffer: Offer | None = None
    id: str
    reference: str
    clientName: str
    clientEmail: str | None = None
    status: str
    # Résultat du dernier envoi e-mail : none / sent / failed (badge dashboard).
    emailReplyCount: int = 0
    emailStatus: str = "none"
    vatRate: float
    discountType: str | None = None
    discountValue: float = 0
    notes: str | None = None
    clientAddress: str | None = None
    siteAddress: str | None = None
    validUntil: str | None = None
    executionDelay: str | None = None
    paymentTerms: str | None = None
    createdAt: str
    conversationId: str | None = None
    # Réponse du client via le lien public (null = pas encore répondu).
    customerDecisionAt: str | None = None
    customerRejectionReason: str | None = None
    publicLinkActive: bool = False
    lines: list[QuoteLineOut]


class ShareLinkOut(BaseModel):
    url: str
    decisionCode: str | None = None


class StatusUpdate(BaseModel):
    selectedOffer: Offer | None = None
    status: str


# Brouillon importé, non enregistré.
class QuoteDraftLine(BaseModel):
    label: str
    quantity: float = 1
    unitPrice: float = 0
    unit: str = "unit"


class QuoteDraftOut(BaseModel):
    clientName: str = ""
    clientEmail: str | None = None
    vatRate: float | None = None  # None : taux par défaut de l'entreprise
    notes: str | None = None
    clientAddress: str | None = None
    siteAddress: str | None = None
    validUntil: str | None = None
    executionDelay: str | None = None
    paymentTerms: str | None = None
    discountType: str | None = None
    discountValue: float = 0
    lines: list[QuoteDraftLine] = []
    # Vrai si l'extraction a produit au moins une ligne exploitable.
    parsed: bool = False
