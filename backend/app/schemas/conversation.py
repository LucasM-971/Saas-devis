from typing import Literal

from pydantic import BaseModel, Field

from app.llm.schemas import MAX_HISTORY_MESSAGES, MAX_MESSAGE_CHARS, HistoryMessage

# Schémas du parcours widget (public).


# Corps envoyé par le widget pour transformer une conversation en devis.
class QuoteFromChatRequest(BaseModel):
    company_public_id: str = Field(max_length=36)
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=MAX_HISTORY_MESSAGES)
    # CHAR(36)
    session_uid: str | None = Field(default=None, max_length=36)
    session_token: str | None = Field(default=None, max_length=100)
    # « Être contacté » : le lieu n'est pas exigé (chantier hors zone, à l'étranger…).
    callback: bool = False


# Une ligne du devis chiffré renvoyée au prospect.
class QuoteLineResult(BaseModel):
    label: str
    unit: str
    quantity: float
    unit_price: float
    line_total: float


# Le devis chiffré (montants en euros, TVA en pourcentage).
class QuoteResult(BaseModel):
    reference: str
    subtotal: float
    tax_rate: float
    tax_amount: float
    total: float
    currency: str = "EUR"
    lines: list[QuoteLineResult]


# Résultat du parcours : soit un devis, soit un lead (demande non chiffrable).
class ChatQuoteResponse(BaseModel):
    session_uid: str | None = None
    session_token: str | None = None
    outcome: Literal["quote", "lead", "missing_info"]
    quote: QuoteResult | None = None
    missing_fields: list[str] = []
    lead_reason: str | None = None
    message: str


# Réponse à l'envoi d'une photo du chantier.
class ChatPhotoResponse(BaseModel):
    callback_form: bool = False
    limit_reached: bool = False
    session_token: str | None = None
    photo_id: str
    session_uid: str
    photos_left: int
    # Réponse du bot (absente pour les photos d'un lot sauf la dernière)
    answer: str | None = None
    buttons: list[str] = []


# ─── Consultation d'une conversation côté dashboard (auth) ───────────────────


# Un message du fil de discussion (transcription stockée dans Conversation.transcript).
class ConversationMessageOut(BaseModel):
    role: str
    content: str
    # Photo jointe par le prospect (GET /conversations/{id}/photos/{photoId})
    photoId: str | None = None


# Transcription complète rattachée à un devis ou un prospect.
class ConversationOut(BaseModel):
    id: str
    status: str
    createdAt: str
    completedAt: str | None = None
    messages: list[ConversationMessageOut]
    # Extraits de la demande (artisan seulement, jamais sur le devis client)
    materials: str | None = None
    budget: str | None = None
