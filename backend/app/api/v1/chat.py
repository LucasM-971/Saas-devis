import dataclasses
import io
import logging
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, EmailStr, Field, TypeAdapter, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.dialects.mysql import insert

from app.api.deps import DbSession
from app.config import settings as app_settings
from app.core.rate_limit import (
    CHAT_MESSAGE_LIMITER,
    CHAT_PHOTO_COMPANY_DAILY_LIMITER,
    CHAT_PHOTO_LIMITER,
    CHAT_QUOTE_LIMITER,
    CHAT_SESSION_LIMITER,
    check_rate_limit,
    llm_capacity,
    rate_limited,
)
from app.llm import client as llm
from app.llm import extractor
from app.llm.canned import canned_reply
from app.llm.glossary import glossary_for
from app.llm.privacy import customer_contacts, minimize_history, minimize_text
from app.llm.prompts import CONTACT_BUTTON, INFO_BUTTON, PHOTO_TURN, QUOTE_BUTTON
from app.llm.schemas import (
    MAX_HISTORY_MESSAGES,
    MAX_MESSAGE_CHARS,
    CatalogItem,
    ChatRequest,
    ChatResponse,
    ExtractionResult,
    HistoryMessage,
    ServiceRef,
)
from app.models import (
    Company,
    Conversation,
    ConversationPhoto,
    Lead,
    PriceItem,
    Quote,
    QuoteLine,
    QuoteVersion,
    Service,
    ServiceZone,
    WidgetSettings,
)
from app.schemas.conversation import (
    ChatPhotoResponse,
    ChatQuoteResponse,
    QuoteFromChatRequest,
    QuoteLineResult,
    QuoteResult,
)
from app.schemas.widget import WidgetConfigOut
from app.services import audit_service, chat_sessions
from app.services.access import has_access
from app.services import conversation_flow as flow
from app.services.pricing_engine import compute_discount
from app.services.quota import quota_for_creation, quote_quota
from app.services.quote_builder import (
    BuildResult,
    ExtractedItem,
    PriceItemRef,
    build_quote,
)
from app.services.references import next_quote_reference
from app.services.vat import applicable_tax_rate
from app.services.geo import postal_code_for_city, postal_in_areas, postal_in_circles
from app.services.company_setup import parse_metiers
from app.services.features import has_feature
from app.services.widget_kb import kb_from_config

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/chat", tags=["chat"])
MAX_TRANSCRIPT_TURNS = 120
# Messages du prospect par conversation. Une qualification prend 5 à 10 échanges :
# 30 laisse de la marge tout en bornant le coût IA d'une conversation qui tourne en rond.
MAX_USER_MESSAGES = 30
# Dès qu'il reste ce nombre de messages, l'IA propose le formulaire de rappel (prospect).
CALLBACK_WARNING_MESSAGES = 3
_LIMIT_MESSAGE = (
    "Nous avons atteint la limite d'échanges pour cette conversation. "
    "Laissez vos coordonnées ci-dessous : un conseiller vous recontactera rapidement."
)
_LIMIT_SENT_MESSAGE = (
    "Nous avons atteint la limite d'échanges pour cette conversation. "
    "Votre demande est bien transmise : un conseiller vous recontactera rapidement."
)


# Quota mensuel de devis atteint : réponse figée, aucun appel IA ni arbre de qualification.
_QUOTA_BLOCKED_MESSAGE = (
    "Nous ne sommes malheureusement pas en mesure de traiter de nouvelles demandes "
    "en ligne pour le moment. Laissez vos coordonnées ci-dessous : "
    "un conseiller vous recontactera."
)
_QUOTA_SENT_MESSAGE = (
    "Votre demande est bien transmise : un conseiller vous recontactera rapidement."
)


# Bloqué si le quota est épuisé, sauf si cette conversation a déjà son devis.
def _quota_blocked(db: DbSession, company: Company, conversation: Conversation) -> bool:
    if not quote_quota(db, company.id, company.plan).exhausted:
        return False
    return db.scalar(select(Quote.id).where(Quote.conversation_id == conversation.id).limit(1)) is None


class ChatSessionIn(BaseModel):
    company_public_id: str = Field(max_length=36)


class ChatSessionOut(BaseModel):
    session_uid: str
    session_token: str

# POST /chat/message → enregistre chaque tour
# POST /chat/quote   → extraction LLM → chiffrage → devis brouillon, sinon lead

# Message affiché au prospect selon le motif d'échec du chiffrage.
_LEAD_MESSAGES = {
    "out_of_zone": (
        "Votre adresse semble hors de notre zone d'intervention. "
        "Nous avons transmis votre demande : un conseiller vous recontactera."
    ),
    "unsupported_service": (
        "Cette prestation n'est pas encore chiffrable en ligne. "
        "Votre demande a été transmise pour être étudiée."
    ),
    "incomplete": (
        "Il nous manque quelques informations pour chiffrer votre projet. "
        "Un conseiller vous recontactera pour finaliser votre devis."
    ),
    # Quota gratuit atteint : on garde la demande en lead
    "quota_exceeded": (
        "Votre demande a bien été enregistrée. "
        "Un conseiller vous recontactera rapidement."
    ),
}
_LEAD_FALLBACK = _LEAD_MESSAGES["incomplete"]


# Codes listés + le code du prospect s'il tombe dans un des cercles de la zone.
def _served_codes(zones: list[ServiceZone], postal_code: str | None) -> list[str]:
    codes = [z.postal_code for z in zones if z.postal_code]
    circles = [
        (z.latitude, z.longitude, z.radius_km)
        for z in zones
        if z.latitude is not None and z.longitude is not None and z.radius_km
    ]
    areas = [(z.area_type, z.area_code) for z in zones if z.area_type and z.area_code]
    if postal_code and (
        (circles and postal_in_circles(postal_code, circles))
        or (areas and postal_in_areas(postal_code, areas))
    ):
        codes.append(postal_code.strip())
    return codes


# L'IA invite à cliquer sur « Faire la demande de devis » mais oublie parfois le bouton :
# sans lui, le prospect ne peut pas transmettre sa demande (c'est le seul bouton de devis).
def _ensure_quote_button(
    answer: str | None, buttons: list[str], *, request_sent: bool = False
) -> list[str]:
    # Demande déjà transmise : on ne repropose jamais les boutons de fin.
    if request_sent:
        return [
            b for b in buttons
            if "demande de devis" not in b.lower() and b not in (INFO_BUTTON, CONTACT_BUTTON)
        ]
    if not answer or QUOTE_BUTTON.lower() not in answer.lower():
        return buttons
    if any("demande de devis" in b.lower() for b in buttons):
        return buttons
    return [QUOTE_BUTTON, INFO_BUTTON]


# Le chiffrage du chat n'est qu'une estimation : le vrai devis part par email après vérification.
def _quote_message(quote: Quote, company_name: str) -> str:
    sending = (
        "vous enverra le devis définitif **par email** dès que possible"
        if quote.customer_email
        else "vous recontactera dès que possible avec le devis définitif"
    )
    return (
        f"Voici votre **devis approximatif** {quote.reference}. Il est donné à titre indicatif : "
        f"un expert de **{company_name}** va vérifier votre demande et {sending}."
    )


# Un devis ou un prospect existe déjà pour cette conversation.
def _request_sent(db: DbSession, conversation: Conversation) -> bool:
    if conversation.id is None:
        return False
    quote = db.scalar(select(Quote.id).where(Quote.conversation_id == conversation.id).limit(1))
    if quote is not None:
        return True
    return db.scalar(select(Lead.id).where(Lead.conversation_id == conversation.id).limit(1)) is not None


# « Paris » sans code postal → un code postal de la commune, pour tester la zone.
def _postal_from_city(extraction: ExtractionResult) -> None:
    postal = (extraction.postal_code or "").strip()
    if len(postal) == 5 and postal.isdigit():
        return
    code = postal_code_for_city(extraction.city)
    if code:
        extraction.postal_code = code


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _get_company(db: DbSession, public_id: str) -> Company:
    company = db.scalar(
        select(Company).where(Company.public_id == public_id, Company.is_active.is_(True))
    )
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    if app_settings.environment == "prod":
        from app.models import Membership, User
        demo = db.scalar(select(Membership.id).join(User, User.id == Membership.user_id).where(
            Membership.company_id == company.id, User.email == app_settings.demo_account_email,
        ))
        if demo:
            raise HTTPException(404, "Entreprise introuvable")
    # Essai terminé sans abonnement : le widget ne s'affiche plus, la page hébergée
    # indique que l'assistant est indisponible.
    if not has_access(db, company):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Assistant indisponible")
    return company


# Public : réponse du bot. La base de connaissances est lue en base, rate-limité par IP.
@router.post("/session", response_model=ChatSessionOut, dependencies=[Depends(rate_limited(CHAT_MESSAGE_LIMITER))])
def start_chat_session(payload: ChatSessionIn, db: DbSession) -> ChatSessionOut:
    company = _get_company(db, payload.company_public_id)
    uid, token = chat_sessions.new_session(company.public_id)
    return ChatSessionOut(session_uid=uid, session_token=token)


@router.post(
    "/message",
    response_model=ChatResponse,
    dependencies=[Depends(rate_limited(CHAT_MESSAGE_LIMITER))],
)
def chat_message(payload: ChatRequest, db: DbSession) -> ChatResponse:
    company = _get_company(db, payload.company_public_id)

    settings = db.scalar(
        select(WidgetSettings).where(WidgetSettings.company_id == company.id)
    )
    qas, blocs, prix_m2, tarifs_m2 = kb_from_config(settings.config if settings else None)

    # Le tour reste dans la transaction tant que le budget IA n'est pas réservé.
    conversation, session_token = _get_or_create_conversation(db, company, payload.session_uid, payload.session_token)
    transcript = conversation.transcript or []

    if _quota_blocked(db, company, conversation):
        # Le formulaire de rappel passe par /chat/quote, qui enregistre un prospect.
        sent = _request_sent(db, conversation)
        db.commit()
        return ChatResponse(
            answer=_QUOTA_SENT_MESSAGE if sent else _QUOTA_BLOCKED_MESSAGE, buttons=[],
            callback_form=not sent, limit_reached=True,
            session_uid=conversation.session_uid, session_token=session_token,
        )

    # Arbre de qualification configuré : il pilote la conversation tant qu'il n'est pas fini.
    tree = _load_tree(settings.config if settings else None)
    if tree is not None:
        # Réessai d'un tour déjà traité (réponse perdue côté client) : on renvoie la
        # même réponse sans appliquer le message une seconde fois au nœud suivant.
        replay = _flow_replay(tree, conversation, payload.message)
        if replay is not None:
            answer, buttons = replay
            return ChatResponse(
                answer=answer, buttons=buttons, session_uid=conversation.session_uid, session_token=session_token,
            )
    is_replay = bool(
        transcript
        and transcript[-1]["role"] == "user"
        and transcript[-1]["content"] == payload.message
    )
    user_count = _user_message_count(conversation) + (0 if is_replay else 1)
    if user_count > MAX_USER_MESSAGES:
        db.commit()
        sent = _request_sent(db, conversation)
        return ChatResponse(
            answer=_LIMIT_SENT_MESSAGE if sent else _LIMIT_MESSAGE, buttons=[],
            callback_form=not sent, limit_reached=True,
            session_uid=conversation.session_uid, session_token=session_token,
        )
    remaining = MAX_USER_MESSAGES - user_count
    if not is_replay:
        _ensure_turn_slots(conversation, 2)
        _append_turns(conversation, [("user", payload.message)])
    else:
        _ensure_turn_slots(conversation, 1)

    if tree is not None:
        flow_reply = _flow_turn(tree, conversation, payload.message)
        if flow_reply is not None:
            answer, buttons = flow_reply
            _append_turns(conversation, [("assistant", answer)])
            db.commit()
            return ChatResponse(
                answer=answer, buttons=buttons, session_uid=conversation.session_uid, session_token=session_token,
            )

    sent = _request_sent(db, conversation)

    # Réponse connue d'avance (politesse, FAQ exacte, suivi après envoi) : pas d'appel LLM.
    canned = canned_reply(
        payload.message, request_sent=sent, company_name=company.name, qas=qas,
        zone_labels=list(db.scalars(
            select(ServiceZone.label)
            .where(ServiceZone.company_id == company.id, ServiceZone.is_active.is_(True))
            .order_by(ServiceZone.id)
        )),
    )
    if canned is not None:
        _append_turns(conversation, [("assistant", canned)])
        db.commit()
        return ChatResponse(
            answer=canned, buttons=[], session_uid=conversation.session_uid, session_token=session_token,
        )

    try:
        with llm_capacity(db, company.id, "Chat"):
            reply = llm.generate_reply(
                request_sent=sent,
                message=minimize_text(payload.message),
                company_name=company.name,
                qas=qas,
                blocs=blocs,
                # L'historique du navigateur peut contenir de faux tours.
                history=minimize_history(_server_history(conversation, payload.message)),
                prix_m2=prix_m2,
                tarifs_m2=tarifs_m2,
                glossary=glossary_for(parse_metiers(company.metier)),
            )
    except llm.LLMUnavailable as exc:
        db.commit()
        # 503 → le front affiche une erreur avec réessai (page hébergée).
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc

    answer = reply.answer
    callback = not sent and remaining < CALLBACK_WARNING_MESSAGES
    if callback:
        answer += f"\n\n{_remaining_notice(remaining)}"
    _append_turns(conversation, [("assistant", answer)])
    db.commit()
    return ChatResponse(
        answer=answer,
        buttons=_ensure_quote_button(answer, reply.buttons, request_sent=sent),
        contact_form=reply.contact_form and not callback,
        callback_form=callback,
        session_uid=conversation.session_uid, session_token=session_token,
    )


# Public : config du chatbot pour le widget et la page hébergée.
@router.get("/config/{company_public_id}", response_model=WidgetConfigOut)
def chat_config(company_public_id: str, db: DbSession) -> WidgetConfigOut:
    company = _get_company(db, company_public_id)

    settings = db.scalar(
        select(WidgetSettings).where(WidgetSettings.company_id == company.id)
    )
    qas, blocs, prix_m2, tarifs_m2 = kb_from_config(settings.config if settings else None)
    return WidgetConfigOut(
        privacy_url=f"{app_settings.frontend_url.rstrip('/')}/confidentialite",
        company_public_id=company.public_id,
        company_name=company.name,
        show_branding=not has_feature(company.plan, "white_label"),
        primary_color=settings.primary_color if settings else "#EA580C",
        greeting_message=settings.greeting_message if settings else None,
        avatar_url=settings.avatar_url if settings else None,
        qas=qas,
        blocs=blocs,
        prix_m2=prix_m2,
        tarifs_m2=tarifs_m2,
    )


# Public : transforme une conversation en devis chiffré ou en lead.
@router.post(
    "/quote",
    response_model=ChatQuoteResponse,
    dependencies=[Depends(rate_limited(CHAT_QUOTE_LIMITER))],
)
def chat_quote(payload: QuoteFromChatRequest, db: DbSession) -> ChatQuoteResponse:
    # Reprendre uniquement la phase SQL qui précède tout appel au fournisseur.
    for attempt in range(3):
        try:
            company, conversation, session_token, existing = _lock_draft(payload, db)
            break
        except OperationalError as error:
            db.rollback()
            if error.orig.args[0] != 1213 or attempt == 2:
                raise
    response_session = dict(session_uid=conversation.session_uid, session_token=session_token)
    transcript = conversation.transcript or []
    # Le verrou de conversation sérialise aussi les réessais après perte de réponse.
    if payload.callback and existing is None and conversation.status == "completed":
        last_user = next((turn for turn in reversed(transcript) if turn["role"] == "user"), None)
        if last_user and last_user["content"] == payload.message:
            lead = db.scalar(select(Lead).where(
                Lead.company_id == company.id, Lead.conversation_id == conversation.id,
            ).order_by(Lead.id.desc()).limit(1))
            if lead is not None:
                return ChatQuoteResponse(
                    outcome="lead", **response_session, lead_reason=lead.reason,
                    message=_LEAD_MESSAGES.get(lead.reason, _LEAD_FALLBACK),
                )
    if (existing and existing.status == "draft" and not existing.artisan_edited
            and not payload.callback and conversation.status == "completed" and transcript
            and transcript[-1]["role"] == "user" and transcript[-1]["content"] == payload.message):
        return ChatQuoteResponse(outcome="quote", **response_session, quote=_quote_result_from_quote(existing),
                                 message=_quote_message(existing, company.name))
    if existing is not None and (existing.status != "draft" or existing.artisan_edited):
        db.commit()
        return ChatQuoteResponse(
            outcome="quote",
            **response_session,
            quote=_quote_result_from_quote(existing),
            message=(
                f"Votre devis {existing.reference} est en cours de traitement. "
                "Un conseiller revient vers vous rapidement."
            ),
        )

    price_items = db.scalars(
        select(PriceItem).where(
            PriceItem.company_id == company.id, PriceItem.is_active.is_(True)
        )
    ).all()
    services = db.scalars(
        select(Service).where(Service.company_id == company.id, Service.is_active.is_(True))
    ).all()
    zones = db.scalars(
        select(ServiceZone).where(
            ServiceZone.company_id == company.id, ServiceZone.is_active.is_(True)
        )
    ).all()

    slug_by_service_id = {s.id: s.slug for s in services}
    catalog = [
        CatalogItem(
            id=str(pi.id),
            label=pi.label,
            unit=pi.unit,
            service_slug=slug_by_service_id.get(pi.service_id),
        )
        for pi in price_items
    ]
    service_refs = [ServiceRef(slug=s.slug, name=s.name) for s in services]

    history, message = _extraction_input(conversation, payload)
    email, phone = customer_contacts(history, message)
    try:
        with llm_capacity(db, company.id, "Extraction de devis"):
            extraction = extractor.extract(
                message=minimize_text(message),
                company_name=company.name,
                history=minimize_history(history),
                catalog=catalog,
                services=service_refs,
                glossary=glossary_for(parse_metiers(company.metier)),
            )
    except llm.LLMUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc

    if email:
        extraction.customer.email = email
    elif extraction.customer.email == "[e-mail masqué]":
        extraction.customer.email = None
    if phone:
        extraction.customer.phone = phone
    elif extraction.customer.phone == "[téléphone masqué]":
        extraction.customer.phone = None
    _clamp_customer(extraction)
    _postal_from_city(extraction)

    # Les réponses de l'arbre (validées serveur) priment sur l'extraction LLM.
    flow_state = _flow_state(conversation)
    if flow_state is not None:
        answers = flow_state.answers
        extraction.service_slug = answers.get("service_slug") or extraction.service_slug
        extraction.postal_code = answers.get("postal_code") or extraction.postal_code
        _apply_tree_surface(extraction, answers.get("surface_m2"), price_items)

    # Coordonnées obligatoires avant tout enregistrement
    missing = _missing_contact_fields(extraction, require_location=not payload.callback)
    if missing:
        db.commit()
        return ChatQuoteResponse(
            outcome="missing_info",
            **response_session,
            missing_fields=missing,
            message=(
                "Pour transmettre votre demande, il me manque : "
                + ", ".join(missing)
                + ". Pouvez-vous me les indiquer ?"
            ),
        )

    result = build_quote(
        service_slug=extraction.service_slug,
        postal_code=extraction.postal_code,
        items=_to_extracted_items(extraction),
        grille=[
            PriceItemRef(id=pi.id, label=pi.label, unit=pi.unit, unit_price=pi.unit_price)
            for pi in price_items
        ],
        supported_services=[s.slug for s in services],
        served_postal_codes=_served_codes(zones, extraction.postal_code),
        tax_rate=applicable_tax_rate(
            company, tree_rate=flow_state.tax_rate if flow_state else None
        ),
    )

    # Un rappel au quota reste identifié comme tel même sans surface ni code postal.
    if (
        (result.computation is not None or payload.callback)
        and existing is None
        and quota_for_creation(db, company.id).exhausted
    ):
        result = BuildResult(computation=None, price_item_ids=(), lead_reason="quota_exceeded")

    _finalize_conversation(db, conversation, payload, extraction)

    if result.computation is None:
        lead = _create_lead(db, company.id, conversation.id, extraction, result.lead_reason)
        lead_name = " ".join(
            p for p in [lead.first_name, lead.last_name] if p
        ) or (lead.email or "Prospect")
        audit_service.record(
            db, company_id=company.id, type_="lead", actor="Widget",
            action="a enregistré un nouveau prospect", target=lead_name,
        )
        db.commit()
        return ChatQuoteResponse(
            outcome="lead",
            **response_session,
            lead_reason=result.lead_reason,
            message=_LEAD_MESSAGES.get(result.lead_reason or "", _LEAD_FALLBACK),
        )

    if existing is not None:
        # Brouillon vivant : la demande enrichie met à jour LE MÊME devis.
        _apply_generated(existing, services, extraction, result)
        quote = existing
        audit_action = "a régénéré le devis (brouillon)"
    else:
        quote = _create_quote(db, company.id, conversation.id, services, extraction, result)
        audit_action = "a généré le devis (brouillon)"
    db.flush()
    _record_ai_version(db, quote, result)
    audit_service.record(
        db, company_id=company.id, type_="ai", actor="IA Quottra",
        action=audit_action, target=quote.reference,
    )
    db.commit()
    db.refresh(quote)
    return ChatQuoteResponse(
        **response_session,
        outcome="quote",
        quote=_serialize_quote(quote, result),
        message=_quote_message(quote, company.name),
    )


# ─── Photos du chantier ───────────────────────────────────────────────────────

# Le widget réduit les photos (≈ 1600 px, JPEG) avant envoi : 5 Mo laisse de la marge.
MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PHOTOS_PER_CONVERSATION = 8
# PHOTO_TURN (llm/prompts.py) est inscrit au transcript : l'IA sait qu'une photo a été
# jointe, sans la voir.


MAX_PHOTO_SIDE = 1600
# Au-delà (≈ 40 Mpx), refus : protège la mémoire contre les « bombes » d'image.
MAX_PHOTO_PIXELS = 40_000_000


# Réencode la photo en JPEG : vérifie que c'est une vraie image, applique l'orientation,
# réduit la taille et retire toutes les métadonnées (position GPS, appareil…).
def _normalize_photo(data: bytes) -> bytes | None:
    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.format not in ("JPEG", "PNG", "WEBP"):
                return None
            if img.width * img.height > MAX_PHOTO_PIXELS:
                return None
            img = ImageOps.exif_transpose(img)
            img.thumbnail((MAX_PHOTO_SIDE, MAX_PHOTO_SIDE))
            out = io.BytesIO()
            img.convert("RGB").save(out, "JPEG", quality=82, optimize=True)
            return out.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None


# Public : photo du chantier jointe à la conversation (visible par l'artisan seulement).
@router.post(
    "/photo",
    response_model=ChatPhotoResponse,
    dependencies=[Depends(rate_limited(CHAT_PHOTO_LIMITER))],
)
def chat_photo(
    db: DbSession,
    company_public_id: str = Form(max_length=36),
    session_uid: str | None = Form(default=None, max_length=36),
    session_token: str | None = Form(default=None, max_length=100),
    file: UploadFile = File(...),
    # Le client ne le demande que pour la dernière photo d'un envoi groupé :
    # une seule réponse de l'IA par lot.
    reply: bool = Form(default=True),
) -> ChatPhotoResponse:
    company = _get_company(db, company_public_id)
    data = file.file.read(MAX_PHOTO_BYTES + 1)
    if not data:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Fichier vide.")
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Photo trop volumineuse (5 Mo maximum)."
        )
    check_rate_limit(CHAT_PHOTO_COMPANY_DAILY_LIMITER, f"company:{company.id}")
    data = _normalize_photo(data)
    if data is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Format non pris en charge (JPEG, PNG ou WebP)."
        )

    conversation, proof = _get_or_create_conversation(db, company, session_uid, session_token)
    _ensure_turn_slots(conversation, 2 if reply else 1)
    count = db.scalar(
        select(func.count())
        .select_from(ConversationPhoto)
        .where(ConversationPhoto.conversation_id == conversation.id)
        .with_for_update()
    )
    if (count or 0) >= MAX_PHOTOS_PER_CONVERSATION:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"{MAX_PHOTOS_PER_CONVERSATION} photos maximum par demande.",
        )

    photo = ConversationPhoto(
        company_id=company.id,
        conversation_id=conversation.id,
        content_type="image/jpeg",
        size=len(data),
        data=data,
    )
    db.add(photo)
    db.flush()
    now = _utcnow()
    conversation.transcript = list(conversation.transcript or []) + [
        {"role": "user", "content": PHOTO_TURN, "photo_id": photo.id, "ts": now.isoformat()}
    ]
    conversation.last_activity_at = now
    blocked = reply and _quota_blocked(db, company, conversation)
    if blocked:
        answer, buttons = _QUOTA_BLOCKED_MESSAGE, []
        _append_turns(conversation, [("assistant", answer)])
        db.commit()
    else:
        answer, buttons = _photo_reply(db, company, conversation) if reply else (None, [])
    if not reply:
        db.commit()
    return ChatPhotoResponse(
        photo_id=str(photo.id),
        limit_reached=blocked,
        callback_form=blocked,
        session_uid=conversation.session_uid,
        session_token=proof,
        photos_left=MAX_PHOTOS_PER_CONVERSATION - (count or 0) - 1,
        answer=answer,
        buttons=_ensure_quote_button(
            answer, buttons, request_sent=reply and _request_sent(db, conversation)
        ),
    )


_PHOTO_THANKS = "Merci pour la photo, elle est bien transmise à l'équipe."


# Réponse du bot à une photo. La photo est déjà enregistrée : en cas d'échec de l'IA,
# on renvoie un simple accusé de réception plutôt qu'une erreur.
def _photo_reply(
    db: DbSession, company: Company, conversation: Conversation
) -> tuple[str, list[str]]:
    settings = db.scalar(
        select(WidgetSettings).where(WidgetSettings.company_id == company.id)
    )
    config = settings.config if settings else None

    # Arbre de qualification en cours : on remercie et on repose la question courante.
    tree = _load_tree(config)
    state = _flow_state(conversation) if tree is not None else None
    if tree is not None and state is not None and state.node_id in tree.nodes and not state.complete:
        node = flow.current_node(tree, state)
        answer, buttons = f"{_PHOTO_THANKS} {node.prompt}", [o.label for o in node.options]
    else:
        qas, blocs, prix_m2, tarifs_m2 = kb_from_config(config)
        try:
            with llm_capacity(db, company.id, "Chat"):
                generated = llm.generate_reply(
                    request_sent=_request_sent(db, conversation),
                    message=PHOTO_TURN,
                    company_name=company.name,
                    qas=qas,
                    blocs=blocs,
                    history=minimize_history(_server_history(conversation, PHOTO_TURN)),
                    prix_m2=prix_m2,
                    tarifs_m2=tarifs_m2,
                    glossary=glossary_for(parse_metiers(company.metier)),
                )
            answer, buttons = generated.answer, generated.buttons
        except (llm.LLMUnavailable, HTTPException):
            answer, buttons = _PHOTO_THANKS, []

    _append_turns(conversation, [("assistant", answer)])
    db.commit()
    return answer, buttons


# ─── Arbre de qualification ───────────────────────────────────────────────────


# Arbre lu dans la config du widget ; un arbre invalide est ignoré (repli LLM) et signalé.
def _load_tree(config: dict | None) -> flow.Tree | None:
    raw = (config or {}).get("qualification_tree")
    if not raw:
        return None
    try:
        return flow.load_tree(raw)
    except (flow.TreeError, KeyError, TypeError, AttributeError):
        logger.exception("Arbre de qualification invalide, repli sur le LLM")
        return None


def _flow_state(conversation: Conversation) -> flow.FlowState | None:
    if not conversation.flow_state:
        return None
    try:
        return flow.FlowState.from_json(conversation.flow_state)
    except (KeyError, TypeError, ValueError, ArithmeticError):
        return None


def _is_m2(unit: str | None) -> bool:
    return (unit or "").strip().casefold().replace("²", "2") == "m2"


# La surface saisie dans l'arbre (validée serveur) remplace la quantité extraite par
# le LLM sur les lignes facturées au m². Les autres unités restent inchangées.
def _apply_tree_surface(
    extraction: ExtractionResult, surface: str | None, price_items: list
) -> None:
    if not surface:
        return
    try:
        quantity = Decimal(surface)
    except (InvalidOperation, ValueError):
        return
    if not quantity.is_finite() or quantity <= 0:
        return
    m2_ids = {str(pi.id) for pi in price_items if _is_m2(pi.unit)}
    for item in extraction.items:
        if str(item.price_item_id) in m2_ids:
            # Le champ est un float : un Decimal ici casse l'enregistrement JSON
            # de la conversation (erreur 500 en fin de chat).
            item.quantity = float(quantity)


# Le dernier tour enregistré est exactement ce message suivi de la réponse du bot,
# et c'est ce message qui a fait avancer l'arbre : c'est un réessai, on rejoue la réponse.
def _flow_replay(
    tree: flow.Tree, conversation: Conversation, message: str
) -> tuple[str, list[str]] | None:
    state = _flow_state(conversation)
    if state is None or state.last_input is None or state.last_input != message:
        return None
    transcript = conversation.transcript or []
    if len(transcript) < 2:
        return None
    user_turn, bot_turn = transcript[-2], transcript[-1]
    if user_turn["role"] != "user" or user_turn["content"] != message:
        return None
    if bot_turn["role"] != "assistant" or state.node_id not in tree.nodes:
        return None
    node = flow.current_node(tree, state)
    return bot_turn["content"], [o.label for o in node.options]


def _prompt(node: flow.Node) -> tuple[str, list[str]]:
    return node.prompt, [o.label for o in node.options]


# Un tour dans l'arbre. None → la qualification est finie, le LLM reprend la main.
def _flow_turn(
    tree: flow.Tree, conversation: Conversation, message: str
) -> tuple[str, list[str]] | None:
    state = _flow_state(conversation)
    if state is not None and state.node_id not in tree.nodes:
        state = None  # arbre modifié depuis : on repart du début
    if state is None:
        state = flow.start(tree)
        conversation.flow_state = state.to_json()
        # Premier message libre : on pose la première question de l'arbre.
        return _prompt(flow.current_node(tree, state))
    if state.complete:
        return None
    # Deux réessais possibles : réponse jamais enregistrée (l'état n'a pas bougé, on
    # rejoue le tour, doublon évité plus haut) ou réponse enregistrée mais perdue
    # (traité par _flow_replay avant d'arriver ici).
    node = flow.current_node(tree, state)
    try:
        if node.type == "choice":
            option = flow.match_option(node, message)
            if option is None:
                # Texte libre hors boutons : on repose la question (routage LLM à venir).
                return (
                    "Pour bien chiffrer votre projet, choisissez une des options : "
                    + node.prompt,
                    [o.label for o in node.options],
                )
            state = flow.answer_choice(tree, state, option.id)
        else:
            state = flow.answer_input(tree, state, message)
    except flow.FlowError as exc:
        return f"{str(exc).capitalize()}. {node.prompt}", [o.label for o in node.options]
    state = dataclasses.replace(state, last_input=message)
    conversation.flow_state = state.to_json()
    return _prompt(flow.current_node(tree, state))


# ─── Persistance de la conversation (un tour = une écriture) ─────────────────


# Récupère ou crée la conversation (session_uid unique par entreprise).
def _lock_draft(payload, db):
    # Après attente du verrou de conversation, relire aussi les lignes et versions
    # du brouillon créées par la demande précédente dans une autre transaction.
    db.connection(execution_options={"isolation_level": "READ COMMITTED"})
    company = _get_company(db, payload.company_public_id)
    conversation, session_token = _get_or_create_conversation(db, company, payload.session_uid, payload.session_token, reserve=True)
    _ensure_turn_slots(conversation, 1)

    # Un devis engagé ou retouché par l'artisan n'est jamais écrasé
    existing = db.scalar(
        select(Quote)
        .where(Quote.company_id == company.id, Quote.conversation_id == conversation.id)
        .order_by(Quote.id.desc())
        .limit(1)
        .with_for_update()
    )
    return company, conversation, session_token, existing


def _get_or_create_conversation(
    db: DbSession, company: Company, session_uid: str | None, token: str | None, *, reserve: bool = False,
) -> tuple[Conversation, str]:
    if not session_uid and not token:
        session_uid, token = chat_sessions.new_session(company.public_id)
    if not session_uid or not token or not chat_sessions.valid_session(company.public_id, session_uid, token):
        raise HTTPException(status.HTTP_409_CONFLICT, "Session de chat invalide ou expirée")
    statement = select(Conversation).where(
        Conversation.company_id == company.id, Conversation.session_uid == session_uid,
    )
    if db.scalar(statement.with_only_columns(Conversation.id)) is None:
        check_rate_limit(CHAT_SESSION_LIMITER, f"company:{company.id}")
        create = insert(Conversation).values(company_id=company.id, session_uid=session_uid, status="open")
        db.execute(create.on_duplicate_key_update(session_uid=create.inserted.session_uid))
        if reserve:
            # Libérer les verrous de clé étrangère avant la numérotation du devis.
            db.commit()
            db.connection(execution_options={"isolation_level": "READ COMMITTED"})
    conversation = db.scalar(statement.with_for_update())
    if conversation is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Session de chat invalide ou expirée")
    return conversation, token


def _user_message_count(conversation: Conversation) -> int:
    return sum(1 for e in conversation.transcript or [] if e.get("role") == "user")


def _remaining_notice(remaining: int) -> str:
    if remaining <= 0:
        return (
            "C'était le dernier message de cette conversation. Laissez vos coordonnées "
            "ci-dessous : un conseiller vous recontactera rapidement."
        )
    plural = "s" if remaining > 1 else ""
    return (
        f"Il vous reste {remaining} message{plural} dans cette conversation. Pour ne rien perdre, "
        "laissez vos coordonnées ci-dessous : un conseiller vous recontactera."
    )


def _ensure_turn_slots(conversation: Conversation, count: int) -> None:
    if len(conversation.transcript or []) + count > MAX_TRANSCRIPT_TURNS:
        raise HTTPException(status.HTTP_409_CONFLICT, "Limite de messages de cette conversation atteinte")


# Ajoute des tours horodatés (réaffectation requise pour la colonne JSON).
def _append_turns(conversation: Conversation, turns: list[tuple[str, str]]) -> None:
    now = _utcnow()
    transcript = list(conversation.transcript or [])
    transcript.extend(
        {"role": role, "content": content, "ts": now.isoformat()} for role, content in turns
    )
    conversation.transcript = transcript
    conversation.last_activity_at = now


# Historique enregistré en base, sans le message courant s'il vient d'être ajouté.
# Borné comme l'historique public (nombre de tours et taille de chaque message).
def _server_history(conversation: Conversation, message: str) -> list[HistoryMessage]:
    transcript = [
        e for e in (conversation.transcript or []) if e.get("role") in ("user", "assistant")
    ]
    if transcript and transcript[-1]["role"] == "user" and transcript[-1]["content"] == message:
        transcript = transcript[:-1]
    return [
        HistoryMessage(role=e["role"], content=str(e["content"])[:MAX_MESSAGE_CHARS])
        for e in transcript[-MAX_HISTORY_MESSAGES:]
    ]


# Historique pour l'extraction : transcript en base, sinon celui du payload.
def _extraction_input(
    conversation: Conversation, payload: QuoteFromChatRequest
) -> tuple[list[HistoryMessage], str]:
    if not conversation.transcript:
        return payload.history, payload.message
    return _server_history(conversation, payload.message), payload.message


# Fige la conversation : transcript, données extraites, statut completed.
def _finalize_conversation(
    db: DbSession,
    conversation: Conversation,
    payload: QuoteFromChatRequest,
    extraction: ExtractionResult,
) -> None:
    transcript = conversation.transcript or []
    if not transcript:
        # Client sans persistance par tour : on fige l'historique transmis.
        _append_turns(
            conversation,
            [(m.role, m.content) for m in payload.history] + [("user", payload.message)],
        )
    else:
        last_user = next((e for e in reversed(transcript) if e["role"] == "user"), None)
        if last_user is None or last_user["content"] != payload.message:
            _append_turns(conversation, [("user", payload.message)])
    conversation.extracted_data = extraction.model_dump(mode="json")
    conversation.status = "completed"
    conversation.completed_at = _utcnow()
    conversation.last_activity_at = conversation.completed_at
    db.flush()


# ─── Helpers de chiffrage / persistance du devis ──────────────────────────────


# Tronque à la taille de la colonne pour éviter une DataError.
def _clamp(value: str | None, limit: int) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value[:limit] or None


_EMAIL_ADAPTER = TypeAdapter(EmailStr)


_REQUIRED_CONTACT = (
    ("first_name", "votre prénom"),
    ("last_name", "votre nom"),
)


# Minimisation (RGPD art. 5.1.c) : un seul moyen de contact suffit.
def _missing_contact_fields(
    extraction: ExtractionResult, *, require_location: bool = True
) -> list[str]:
    missing = [
        label for attr, label in _REQUIRED_CONTACT
        if not getattr(extraction.customer, attr)
    ]
    if not (extraction.customer.email or extraction.customer.phone):
        missing.append("votre adresse email ou votre numéro de téléphone")
    postal = (extraction.postal_code or "").strip()
    if require_location and not (len(postal) == 5 and postal.isdigit()):
        missing.append("la ville ou le code postal du chantier")
    return missing


# E-mail invalide ou trop long → None (jamais tronqué).
def _clean_email(value: str | None) -> str | None:
    if value is None or len(value) > 255:
        return None
    try:
        return _EMAIL_ADAPTER.validate_python(value.strip())
    except ValidationError:
        return None


# Borne les coordonnées extraites aux tailles des colonnes leads / quotes.
def _clamp_customer(extraction: ExtractionResult) -> None:
    customer = extraction.customer
    customer.first_name = _clamp(customer.first_name, 100)
    customer.last_name = _clamp(customer.last_name, 100)
    customer.email = _clean_email(customer.email)
    customer.phone = _clamp(customer.phone, 30)
    customer.address = _clamp(customer.address, 255)


# Convertit les postes extraits en entrées déterministes (ids invalides ignorés).
def _to_extracted_items(extraction: ExtractionResult) -> list[ExtractedItem]:
    items: list[ExtractedItem] = []
    for it in extraction.items:
        try:
            price_item_id = int(it.price_item_id)
        except (TypeError, ValueError):
            continue
        items.append(ExtractedItem(price_item_id=price_item_id, quantity=Decimal(str(it.quantity))))
    return items


# Demande du prospect pour l'artisan : notes + matériaux choisis ou budget annoncé.
def _request_summary(extraction: ExtractionResult) -> str | None:
    parts = [
        extraction.notes,
        f"Matériaux choisis : {extraction.materials}" if extraction.materials else None,
        f"Budget indiqué : {extraction.budget}" if extraction.budget else None,
    ]
    text = "\n".join(p.strip() for p in parts if p and p.strip())
    return text or None


def _create_lead(
    db: DbSession,
    company_id: int,
    conversation_id: int,
    extraction: ExtractionResult,
    reason: str | None,
) -> Lead:
    lead = Lead(
        company_id=company_id,
        conversation_id=conversation_id,
        first_name=extraction.customer.first_name,
        last_name=extraction.customer.last_name,
        email=extraction.customer.email,
        phone=extraction.customer.phone,
        request_text=_request_summary(extraction),
        reason=reason or "other",
    )
    db.add(lead)
    return lead


# Applique le chiffrage au devis sans effacer les coordonnées existantes.
def _apply_generated(
    quote: Quote,
    services: list[Service],
    extraction: ExtractionResult,
    result: BuildResult,
) -> None:
    computation = result.computation
    assert computation is not None  # garanti par l'appelant
    quote.service_id = next(
        (s.id for s in services if s.slug == extraction.service_slug), None
    )
    quote.customer_first_name = extraction.customer.first_name or quote.customer_first_name
    quote.customer_last_name = extraction.customer.last_name or quote.customer_last_name
    quote.customer_email = extraction.customer.email or quote.customer_email
    quote.customer_phone = extraction.customer.phone or quote.customer_phone
    quote.customer_address = extraction.customer.address or quote.customer_address
    quote.subtotal = computation.subtotal
    quote.tax_rate = computation.tax_rate
    quote.total = computation.total
    quote.lines = [
        QuoteLine(
            price_item_id=price_item_id,
            label=computed.label,
            unit=computed.unit,
            quantity=computed.quantity,
            unit_price=computed.unit_price,
            line_total=computed.line_total,
            position=i,
        )
        for i, (price_item_id, computed) in enumerate(
            zip(result.price_item_ids, computation.lines)
        )
    ]


def _create_quote(
    db: DbSession,
    company_id: int,
    conversation_id: int,
    services: list[Service],
    extraction: ExtractionResult,
    result: BuildResult,
) -> Quote:
    quote = Quote(
        company_id=company_id,
        conversation_id=conversation_id,
        reference=next_quote_reference(db, company_id),
        status="draft",
    )
    _apply_generated(quote, services, extraction, result)
    db.add(quote)
    return quote


# Version IA conservée pour la comparer à l'envoi final
def _record_ai_version(db: DbSession, quote: Quote, result: BuildResult) -> None:
    computation = result.computation
    assert computation is not None
    last = (
        db.scalar(
            select(func.max(QuoteVersion.version_number)).where(
                QuoteVersion.quote_id == quote.id
            )
        )
        or 0
    )
    version = QuoteVersion(
        quote_id=quote.id,
        version_number=last + 1,
        source="ai",
        data={
            "subtotal": str(computation.subtotal),
            "tax_rate": str(computation.tax_rate),
            "total": str(computation.total),
            "lines": [
                {
                    "label": line.label,
                    "unit": line.unit,
                    "quantity": str(line.quantity),
                    "unit_price": str(line.unit_price),
                    "line_total": str(line.line_total),
                }
                for line in computation.lines
            ],
        },
    )
    db.add(version)
    db.flush()
    quote.current_version_id = version.id


def _serialize_quote(quote: Quote, result: BuildResult) -> QuoteResult:
    computation = result.computation
    assert computation is not None
    return QuoteResult(
        reference=quote.reference,
        subtotal=float(computation.subtotal),
        tax_rate=float(computation.tax_rate),
        tax_amount=float(computation.tax_amount),
        total=float(computation.total),
        currency=quote.currency,
        lines=[
            QuoteLineResult(
                label=line.label,
                unit=line.unit,
                quantity=float(line.quantity),
                unit_price=float(line.unit_price),
                line_total=float(line.line_total),
            )
            for line in computation.lines
        ],
    )


# Sérialise un devis existant sans le recalculer.
def _quote_result_from_quote(quote: Quote) -> QuoteResult:
    discount = compute_discount(
        quote.subtotal, quote.discount_type, quote.discount_value or Decimal(0)
    )
    net = quote.subtotal - discount
    return QuoteResult(
        reference=quote.reference,
        subtotal=float(quote.subtotal),
        tax_rate=float(quote.tax_rate),
        tax_amount=float(quote.total - net),
        total=float(quote.total),
        currency=quote.currency,
        lines=[
            QuoteLineResult(
                label=line.label,
                unit=line.unit,
                quantity=float(line.quantity),
                unit_price=float(line.unit_price),
                line_total=float(line.line_total),
            )
            for line in sorted(quote.lines, key=lambda x: x.position)
        ],
    )
