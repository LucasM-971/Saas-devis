from typing import Annotated, Literal

from pydantic import BaseModel, Field

# Limites de taille de la surface publique
MAX_HISTORY_MESSAGES = 60
MAX_MESSAGE_CHARS = 2000


# Une entrée question / réponse de la base de connaissances.
class QAItem(BaseModel):
    question: str
    answer: str


# Un message à boutons : déclenché quand le prospect dit quelque chose de proche du trigger.
class BlocItem(BaseModel):
    trigger: str
    text: str
    buttons: list[str] = Field(default_factory=list)


# Tarif au m² d'une catégorie de travaux (sol, mur…), éventuellement par zone.
class TarifM2Item(BaseModel):
    categorie: str = Field(default="", max_length=80)
    zone: str = Field(default="", max_length=80)
    prix: str = Field(default="", max_length=20)


# Un tour de conversation déjà échangé (pour le contexte multi-tours).
class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=MAX_MESSAGE_CHARS)


# Requête du widget / page hébergée.
class ChatRequest(BaseModel):
    company_public_id: str = Field(max_length=36)
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=MAX_HISTORY_MESSAGES)
    # Absent → généré par le serveur
    session_uid: str | None = Field(default=None, max_length=36)
    session_token: str | None = Field(default=None, max_length=100)


# Entrées de l'aperçu : mêmes plafonds que la configuration publiée (WidgetSettingsIn),
# pour que l'aperçu ne serve pas à envoyer des prompts géants au LLM.
class PreviewQAItem(QAItem):
    question: str = Field(max_length=500)
    answer: str = Field(max_length=2000)


class PreviewBlocItem(BlocItem):
    trigger: str = Field(max_length=200)
    text: str = Field(max_length=2000)
    buttons: list[Annotated[str, Field(max_length=80)]] = Field(
        default_factory=list, max_length=6
    )


# Requête de l'aperçu du dashboard.
class ChatPreviewRequest(BaseModel):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)
    qas: list[PreviewQAItem] = Field(default_factory=list, max_length=100)
    blocs: list[PreviewBlocItem] = Field(default_factory=list, max_length=50)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=MAX_HISTORY_MESSAGES)
    prix_m2: str | None = Field(default=None, max_length=50)
    tarifs_m2: list[TarifM2Item] = Field(default_factory=list, max_length=50)


# Réponse renvoyée au widget : texte du bot + boutons de suivi.
class ChatResponse(BaseModel):
    answer: str
    buttons: list[str] = Field(default_factory=list)
    # Le front affiche le formulaire de coordonnées sous la réponse.
    contact_form: bool = False
    # Fin de conversation proche : formulaire « Être recontacté » qui crée directement un prospect.
    callback_form: bool = False
    # Limite de messages atteinte : le front désactive la saisie.
    limit_reached: bool = False
    # null pour l'aperçu
    session_uid: str | None = None
    session_token: str | None = None


# ─── Extraction structurée ───


# Un service proposé par l'entreprise (cible d'éligibilité).
class ServiceRef(BaseModel):
    slug: str
    name: str


# Un poste chiffrable de la grille, présenté au LLM pour qu'il y associe des quantités.
class CatalogItem(BaseModel):
    id: str
    label: str
    unit: str
    service_slug: str | None = None


# Coordonnées du prospect, extraites seulement si elles apparaissent explicitement.
class ExtractedCustomer(BaseModel):
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None  # adresse postale du chantier (rue, CP, ville)


# Un poste retenu par le LLM : identifiant de la grille + quantité (jamais de prix).
class ExtractedLineItem(BaseModel):
    price_item_id: str
    quantity: float


# Résultat de l'extraction : la matière première du chiffrage déterministe.
class ExtractionResult(BaseModel):
    service_slug: str | None = None
    postal_code: str | None = None
    city: str | None = None  # ville du chantier, si citée sans code postal
    customer: ExtractedCustomer = Field(default_factory=ExtractedCustomer)
    items: list[ExtractedLineItem] = Field(default_factory=list)
    # Matériaux choisis par le prospect, ou budget s'il laisse l'artisan choisir.
    materials: str | None = None
    budget: str | None = None
    notes: str | None = None
