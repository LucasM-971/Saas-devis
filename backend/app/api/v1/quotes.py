import smtplib
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import func, or_, select

from app.api.deps import ActiveMembership, DbSession
from app.api.v1.quote_templates import active_template_config
from app.config import settings
from app.core.legal import missing_quote_mentions
from app.core.rate_limit import IMPORT_LIMITER, QUOTE_PDF_LIMITER, check_rate_limit, llm_capacity
from app.email.sender import EmailNotConfigured
from app.models import Company, Quote, User
from app.models.quote import QuoteReply
from app.schemas.quote import (
    QuoteCreate,
    QuoteDraftLine,
    QuoteDraftOut,
    QuoteLineOut,
    QuoteOut,
    QuotePreview,
    ShareLinkOut,
    StatusUpdate,
)
from app.services import audit_service, quote_import, quote_links
from app.services.permissions import (
    authorize_sender,
    document_allowed,
    require_verified_email,
    require_writer,
)
from app.services.features import has_feature
from app.services.quota import quota_for_creation
from app.core import content_guard
from app.services.quote_mailer import send_quote_email
from app.services.quote_offers import price_lines, select_offer
from app.services.quote_pdf import PdfUnavailable, render_quote_pdf
from app.services.quote_replies import new_address
from app.services.quote_state_machine import (
    InvalidTransition,
    assert_transition,
    can_transition,
)
from app.services.quote_status import FR_TO_EN, to_en, to_fr
from app.services.quote_thread import ReplyIn, send_reply, serialize_message
from app.services.references import next_quote_reference
from app.services.reply_notifications import ReadReceipt, mark_read, notifications
from app.services.send_caps import reserve_email

# Taille maximale d'un fichier importé (5 Mo) : borne l'usage mémoire du parsing.
MAX_IMPORT_BYTES = 5 * 1024 * 1024

router = APIRouter(prefix="/api/v1/quotes", tags=["quotes"])

# Libellé d'audit par statut cible.
_STATUS_AUDIT_LABELS = {
    "pending": "a mis en attente le devis",
    "validated": "a validé le devis",
    "sent": "a envoyé le devis",
    "accepted": "a marqué accepté le devis",
    "rejected": "a marqué refusé le devis",
    "expired": "a marqué expiré le devis",
}


def _serialize(quote: Quote) -> QuoteOut:
    client_name = " ".join(
        p for p in [quote.customer_first_name, quote.customer_last_name] if p
    )
    return QuoteOut(
        id=str(quote.id),
        reference=quote.reference,
        clientName=client_name,
        materialsCost=quote.materials_cost,
        laborCost=quote.labor_cost,
        economyLines=(quote.offers or {}).get("economy"),
        premiumLines=(quote.offers or {}).get("premium"),
        selectedOffer=quote.selected_offer,
        clientEmail=quote.customer_email,
        status=to_fr(quote.status),
        emailStatus=quote.email_status,
        emailReplyCount=quote.email_reply_count or 0,
        vatRate=float(quote.tax_rate) / 100,
        discountType=quote.discount_type,
        discountValue=float(quote.discount_value or 0),
        notes=quote.notes,
        clientAddress=quote.customer_address,
        siteAddress=quote.site_address,
        validUntil=quote.valid_until.isoformat() if quote.valid_until else None,
        executionDelay=quote.execution_delay,
        paymentTerms=quote.payment_terms,
        createdAt=quote.created_at.date().isoformat(),
        conversationId=str(quote.conversation_id) if quote.conversation_id else None,
        customerDecisionAt=(
            quote.customer_decision_at.isoformat() if quote.customer_decision_at else None
        ),
        customerRejectionReason=quote.customer_rejection_reason,
        publicLinkActive=quote_links.is_link_active(quote, quote_links.utc_now()),
        lines=[
            QuoteLineOut(
                id=str(line.id),
                label=line.label,
                quantity=float(line.quantity),
                unitPrice=float(line.unit_price),
                unit=line.unit,
                vatRate=None if line.tax_rate is None else float(line.tax_rate) / 100,
            )
            for line in sorted(quote.lines, key=lambda x: x.position)
        ],
    )


# Recalcule les montants du devis à partir du payload (source de vérité serveur).
def _apply_computation(quote: Quote, payload: QuoteCreate, company: Company | None) -> None:
    if company is not None and company.vat_exempt:
        # Franchise en base (art. 293 B du CGI) : aucune TVA, quel que soit le payload.
        no_vat = lambda lines: [line.model_copy(update={"vatRate": None}) for line in lines or []]
        payload = payload.model_copy(update={
            "vatRate": 0,
            "lines": no_vat(payload.lines),
            "economyLines": no_vat(payload.economyLines) if payload.economyLines else payload.economyLines,
            "premiumLines": no_vat(payload.premiumLines) if payload.premiumLines else payload.premiumLines,
        })
    tax_rate = Decimal(str(payload.vatRate)) * 100
    quote.materials_cost = payload.materialsCost
    quote.labor_cost = payload.laborCost
    quote.offers = None
    if payload.economyLines and payload.premiumLines:
        quote.offers = {
            "economy": [line.model_dump() for line in payload.economyLines],
            "premium": [line.model_dump() for line in payload.premiumLines],
        }
    # Découpe le nom complet en prénom/nom, tronqué à 100 caractères
    first, _, last = payload.clientName.strip().partition(" ")
    quote.customer_first_name = first[:100]
    quote.customer_last_name = last[:100] or None
    quote.customer_email = payload.clientEmail
    quote.tax_rate = tax_rate
    quote.discount_type = payload.discountType
    quote.discount_value = Decimal(str(payload.discountValue))
    quote.notes = payload.notes
    quote.customer_address = (payload.clientAddress or "").strip() or None
    quote.site_address = (payload.siteAddress or "").strip() or None
    quote.valid_until = payload.validUntil
    quote.execution_delay = (payload.executionDelay or "").strip() or None
    quote.payment_terms = (payload.paymentTerms or "").strip() or None
    price_lines(quote, payload.lines)


@router.get("", response_model=list[QuoteOut])
def list_quotes(db: DbSession, membership: ActiveMembership) -> list[QuoteOut]:
    quotes = db.scalars(
        select(Quote).where(Quote.company_id == membership.company_id).order_by(Quote.created_at.desc())
    ).all()
    return [_serialize(q) for q in quotes]


@router.get("/page")
def quote_page(
    db: DbSession, membership: ActiveMembership,
    page: int = Query(1, ge=1), search: str = Query("", max_length=255),
    statuses: str = Query("", max_length=100),
):
    scope = Quote.company_id == membership.company_id
    conditions = [scope]
    if statuses:
        keys = statuses.split(",")
        if any(key not in FR_TO_EN for key in keys):
            raise HTTPException(422, "Statut de devis inconnu")
        conditions.append(Quote.status.in_([to_en(key) for key in keys]))
    name = func.trim(func.concat_ws(" ", Quote.customer_first_name, Quote.customer_last_name))
    if needle := search.strip():
        conditions.append(or_(Quote.reference.contains(needle, autoescape=True),
                              name.contains(needle, autoescape=True)))
    counts = dict.fromkeys(FR_TO_EN, 0)
    outstanding = Decimal(0)
    for state, count, amount in db.execute(
        select(Quote.status, func.count(), func.sum(Quote.total)).where(scope).group_by(Quote.status)
    ):
        counts[to_fr(state)] = count
        if state in {"pending", "validated", "sent"}:
            outstanding += amount
    total, clients, amount = db.execute(select(
        func.count(), func.count(func.distinct(func.nullif(func.regexp_replace(name, "[[:space:]]+", " "), ""))),
        func.sum(Quote.total),
    ).select_from(Quote).where(*conditions)).one()
    size = 10
    page = min(page, max(1, (total + size - 1) // size))
    records = db.scalars(select(Quote).where(*conditions)
                         .order_by(Quote.created_at.desc(), Quote.id.desc())
                         .offset((page - 1) * size).limit(size))
    return dict(items=[_serialize(q) for q in records], page=page, pageSize=size, total=total,
                clients=clients, amount=float(amount or 0), counts=counts, outstanding=float(outstanding))


@router.get("/reply-notifications")
def reply_notifications(db: DbSession, membership: ActiveMembership, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    return notifications(db, membership)


@router.post("/{quote_id}/replies/read", status_code=204)
def read_replies(quote_id: int, payload: ReadReceipt, db: DbSession, membership: ActiveMembership) -> Response:
    mark_read(db, membership, quote_id, payload.lastReplyId)
    return Response(status_code=204)


@router.get("/{quote_id}/replies")
def list_replies(quote_id: int, db: DbSession, membership: ActiveMembership):
    quote = db.get(Quote, quote_id)
    if not quote or quote.company_id != membership.company_id:
        raise HTTPException(404, "Devis introuvable")
    if not document_allowed(db, membership, "quote", quote.id):
        raise HTTPException(403, "Accès au devis requis")
    rows = db.scalars(select(QuoteReply).where(QuoteReply.quote_id == quote.id)
                      .order_by(QuoteReply.received_at.desc(), QuoteReply.id.desc()))
    return [serialize_message(row) for row in rows]


@router.post("/{quote_id}/replies")
def reply_to_client(quote_id: int, payload: ReplyIn, db: DbSession, membership: ActiveMembership):
    require_writer(membership)
    user = db.get(User, membership.user_id)
    require_verified_email(user)
    quote = _get_owned_quote(db, membership, quote_id)
    if not document_allowed(db, membership, "quote", quote.id):
        raise HTTPException(403, "Accès au devis requis")
    return send_reply(db, quote, user, payload)


@router.get("/{quote_id:int}", response_model=QuoteOut)
def quote_detail(quote_id: int, db: DbSession, membership: ActiveMembership):
    quote = db.scalar(select(Quote).where(Quote.id == quote_id, Quote.company_id == membership.company_id))
    if quote is None:
        raise HTTPException(404, "Devis introuvable")
    return _serialize(quote)


# Verrou de ligne : évite qu'un PATCH concurrent modifie un devis déjà envoyé
def _get_owned_quote(db: DbSession, membership: ActiveMembership, quote_id: int) -> Quote:
    quote = db.get(Quote, quote_id, with_for_update=True)
    if quote is None or quote.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Devis introuvable")
    return quote


# Refuse la création si le quota mensuel de devis est atteint (plan gratuit).
def _assert_quota(db: DbSession, membership: ActiveMembership) -> None:
    quota = quota_for_creation(db, membership.company_id)
    if quota.exhausted:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"Quota atteint ({quota.limit} devis/mois en plan gratuit). "
            "Passez à une offre supérieure pour créer plus de devis ce mois-ci.",
        )


# Persiste un devis brouillon à partir d'un payload (création manuelle ou exemple).
def _create_draft(
    db: DbSession, membership: ActiveMembership, payload: QuoteCreate, audit_action: str
) -> QuoteOut:
    quote = Quote(
        company_id=membership.company_id,
        reference=next_quote_reference(db, membership.company_id),
        status="draft",
        created_by=membership.user_id,
    )
    _apply_computation(quote, payload, db.get(Company, membership.company_id))
    db.add(quote)
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action=audit_action, target=quote.reference, actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(quote)
    return _serialize(quote)


# Statuts dont le contenu n'est plus modifiable
_LOCKED_STATUSES = ("sent", "accepted", "rejected", "expired")


# Extrait un brouillon depuis un fichier (PDF/DOCX/texte), sans rien enregistrer.
@router.post("/import", response_model=QuoteDraftOut)
def import_quote(
    membership: ActiveMembership,
    db: DbSession,
    file: UploadFile = File(...),
) -> QuoteDraftOut:
    require_writer(membership)
    # L'analyse passe par l'IA : débit par utilisateur et budget de l'entreprise.
    check_rate_limit(IMPORT_LIMITER, f"user:{membership.user_id}")
    content = file.file.read(MAX_IMPORT_BYTES + 1)
    if not content:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Fichier vide.")
    if len(content) > MAX_IMPORT_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            "Fichier trop volumineux (5 Mo maximum).",
        )
    try:
        extracted = quote_import.extract_isolated(file.filename or "", content)
    except quote_import.ImportBusy as exc:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Trop de requêtes. Réessayez dans quelques instants.",
            headers={"Retry-After": "5"},
        ) from exc
    except quote_import.UnsupportedFile as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    try:
        with llm_capacity(db, membership.company_id, "Import de devis"):
            if content.startswith(b"%PDF-") and not extracted.strip():
                draft = quote_import.parse_scanned_pdf(content)
            else:
                draft = quote_import.parse_draft(extracted)
    except quote_import.UnsupportedFile as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc

    return QuoteDraftOut(
        clientName=draft.client_name,
        clientEmail=draft.client_email,
        vatRate=draft.vat_rate,
        notes=draft.notes,
        clientAddress=draft.client_address,
        siteAddress=draft.site_address,
        validUntil=draft.valid_until,
        executionDelay=draft.execution_delay,
        paymentTerms=draft.payment_terms,
        discountType=draft.discount_type,
        discountValue=draft.discount_value,
        lines=[
            QuoteDraftLine(
                label=l.label,
                quantity=l.quantity,
                unitPrice=l.unit_price,
                unit=l.unit,
            )
            for l in draft.lines
        ],
        parsed=bool(draft.lines),
    )


@router.post("", response_model=QuoteOut, status_code=status.HTTP_201_CREATED)
def create_quote(payload: QuoteCreate, db: DbSession, membership: ActiveMembership) -> QuoteOut:
    require_writer(membership)
    _assert_quota(db, membership)
    return _create_draft(db, membership, payload, "a créé le devis")


@router.patch("/{quote_id}", response_model=QuoteOut)
def update_quote(
    quote_id: int, payload: QuoteCreate, db: DbSession, membership: ActiveMembership
) -> QuoteOut:
    require_writer(membership)
    quote = _get_owned_quote(db, membership, quote_id)
    if quote.status in _LOCKED_STATUSES:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Ce devis a été envoyé ou clôturé : son contenu ne peut plus être modifié.",
        )
    _apply_computation(quote, payload, db.get(Company, membership.company_id))
    # Retouché par l'artisan : le chat ne l'écrasera plus
    quote.artisan_edited = True
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a modifié le devis", target=quote.reference, actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(quote)
    return _serialize(quote)


@router.patch("/{quote_id}/status", response_model=QuoteOut)
def update_status(
    quote_id: int, payload: StatusUpdate, db: DbSession, membership: ActiveMembership
) -> QuoteOut:
    require_writer(membership)
    quote = _get_owned_quote(db, membership, quote_id)
    target = to_en(payload.status)
    try:
        assert_transition(quote.status, target)
    except InvalidTransition as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    if target == "accepted":
        select_offer(quote, payload.selectedOffer)
    quote.status = target
    if target in ("accepted", "rejected", "expired"):
        quote_links.revoke_link(quote)
    quote.reminder_to = None
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action=_STATUS_AUDIT_LABELS.get(target, "a changé le statut du devis"),
        target=quote.reference, actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(quote)
    return _serialize(quote)


def _public_url(token: str) -> str:
    return f"{settings.frontend_url.rstrip('/')}/d#{token}"


def _render_issued_pdf(db: DbSession, quote: Quote, company: Company) -> bytes:
    return _render_pdf(quote, company, active_template_config(db, company))


def _render_pdf(quote: Quote, company: Company, template: dict | None) -> bytes:
    try:
        return render_quote_pdf(quote, company, template=template)
    except PdfUnavailable as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Génération du PDF indisponible sur ce serveur (WeasyPrint).",
        ) from exc


@router.post("/preview-pdf", response_class=Response)
def preview_pdf(payload: QuotePreview, db: DbSession, membership: ActiveMembership) -> Response:
    """Aperçu sans écriture. L'envoi recalcule toujours le PDF depuis les données enregistrées."""
    check_rate_limit(QUOTE_PDF_LIMITER, str(membership.user_id))
    company = db.get(Company, membership.company_id)
    if payload.template is not None:
        if not has_feature(company.plan, "quote_customization"):
            raise HTTPException(403, "Personnalisation indisponible.")
        template = payload.template.model_dump()
    else:
        template = active_template_config(db, company)

    reference = "DEV-2026-0042" if payload.template else "NOUVEAU"
    draft = Quote(reference=reference, created_at=quote_links.utc_now())
    if payload.quoteId is not None:
        original = db.get(Quote, payload.quoteId)
        if original is None or original.company_id != membership.company_id:
            raise HTTPException(404, "Devis introuvable")
        if not document_allowed(db, membership, "quote", original.id):
            raise HTTPException(403, "Accès au document refusé")
        draft.reference = original.reference
        draft.created_at = original.created_at
        draft.customer_phone = original.customer_phone
        draft.selected_offer = original.selected_offer
    _apply_computation(draft, payload, company)
    draft.valid_until = quote_links.valid_until(draft)
    pdf = _render_pdf(draft, company, template)
    return Response(pdf, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})


# Lien à transmettre soi-même (SMS, WhatsApp…) : le client y complète ses
# coordonnées puis accepte ou refuse. Un devis validé passe à « envoyé ».
@router.post("/{quote_id}/share-link", response_model=ShareLinkOut)
def share_link(
    quote_id: int, db: DbSession, membership: ActiveMembership, response: Response,
) -> ShareLinkOut:
    require_writer(membership)
    require_verified_email(db.get(User, membership.user_id))
    quote = _get_owned_quote(db, membership, quote_id)
    now = quote_links.utc_now()
    if quote.status not in ("validated", "sent") or quote_links.valid_until(quote) < now.date():
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Validez le devis avant de partager le lien au client.",
        )
    if quote.sent_pdf is None:
        company = db.get(Company, membership.company_id)
        missing = missing_quote_mentions(company)
        if missing:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Mentions obligatoires manquantes dans Paramètres avant de partager un devis : "
                + ", ".join(missing) + ".",
            )
        quote.valid_until = quote_links.valid_until(quote)
        quote.sent_pdf = _render_issued_pdf(db, quote, company)
    quote.status = "sent"
    quote.sent_at = quote.sent_at or now
    token, code = quote_links.issue_link(quote, now)
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a créé un lien client pour le devis", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return ShareLinkOut(url=_public_url(token), decisionCode=code)


@router.delete("/{quote_id}/share-link", status_code=status.HTTP_204_NO_CONTENT)
def revoke_share_link(quote_id: int, db: DbSession, membership: ActiveMembership) -> None:
    require_writer(membership)
    quote = _get_owned_quote(db, membership, quote_id)
    if quote.public_token_hash is None:
        return
    quote_links.revoke_link(quote)
    quote.reminder_to = None
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a révoqué le lien client du devis", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()


@router.get("/{quote_id}/document/{version}")
def quote_document(
    quote_id: int, version: Literal["issued", "accepted"], db: DbSession, membership: ActiveMembership
) -> Response:
    quote = db.scalar(select(Quote).where(Quote.id == quote_id, Quote.company_id == membership.company_id))
    if quote and not document_allowed(db, membership, "quote", quote.id):
        raise HTTPException(403, "Accès au document refusé")
    pdf = (quote.sent_pdf if version == "issued" else quote.accepted_pdf) if quote else None
    if pdf is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Cette version du devis n'est pas archivée")
    return Response(pdf, media_type="application/pdf", headers={"Cache-Control": "no-store"})


# Envoie le devis en PDF au client (synchrone) et stocke le PDF envoyé.
@router.post("/{quote_id}/send", response_model=QuoteOut)
def send_quote(quote_id: int, db: DbSession, membership: ActiveMembership) -> QuoteOut:
    require_writer(membership)
    sender = db.get(User, membership.user_id)
    require_verified_email(sender)
    quote = _get_owned_quote(db, membership, quote_id)
    if not quote.customer_email:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Renseignez l'e-mail du client avant d'envoyer le devis.",
        )
    now = quote_links.utc_now()
    if not can_transition(quote.status, "sent") or quote_links.valid_until(quote) < now.date():
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Le devis doit être validé avant d'être envoyé au client.",
        )

    company = db.get(Company, membership.company_id)
    # Données antérieures aux validations : on bloque aussi à l'envoi.
    if content_guard.contains_brand(company.name):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, content_guard.BRAND_MESSAGE)
    if content_guard.contains_url(quote.notes):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Retirez les liens des notes du devis avant de l'envoyer.",
        )
    missing = missing_quote_mentions(company)
    if not quote.customer_address:
        missing.append("adresse du client (sur le devis)")
    if missing:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Mentions obligatoires manquantes dans Paramètres avant d'envoyer un devis : "
            + ", ".join(missing) + ".",
        )
    quote.valid_until = quote_links.valid_until(quote)
    pdf = _render_issued_pdf(db, quote, company)
    token, _ = quote_links.issue_link(quote, now)
    respond_url = _public_url(token)
    reserve_email(company.id)
    try:
        # Le client répond à l'artisan, pas à l'adresse no-reply de la plateforme.
        quote.reply_address = new_address(db)
        reply_to = quote.reply_address or company.contact_email or sender.email
        sent_text = send_quote_email(quote, company, pdf, reply_to=reply_to, respond_url=respond_url)
    except EmailNotConfigured as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Envoi d'e-mails non configuré sur ce serveur (SMTP).",
        ) from exc
    except (smtplib.SMTPException, OSError) as exc:
        # Échec d'envoi : statut inchangé
        db.rollback()
        quote.email_status = "failed"
        db.commit()
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            "L'envoi de l'e-mail a échoué. Vérifiez l'adresse du client ou réessayez.",
        ) from exc

    if isinstance(sent_text, str):
        db.add(QuoteReply(
            quote_id=quote.id, kind="quote", provider_id=f"quote:{quote.id}",
            sender=company.name, subject="Votre devis — Quottra",
            body=sent_text[:15000], received_at=now,
        ))
    quote.email_status = "sent"
    quote.sent_pdf = pdf
    quote.status = "sent"
    quote.sent_at = now
    authorize_sender(quote, sender)
    quote.reminder_to = quote.customer_email if company.quote_reminders else None
    quote.reminder_count = 0
    quote.last_reminder_at = None
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a envoyé le devis par e-mail", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(quote)
    return _serialize(quote)


# Supprime un brouillon (les devis engagés se clôturent via les statuts).
@router.delete("/{quote_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quote(quote_id: int, db: DbSession, membership: ActiveMembership) -> None:
    require_writer(membership)
    quote = _get_owned_quote(db, membership, quote_id)
    if quote.status != "draft":
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Seul un brouillon peut être supprimé — marquez plutôt le devis refusé ou expiré.",
        )
    audit_service.record(
        db, company_id=membership.company_id, type_="quote",
        action="a supprimé le brouillon", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.delete(quote)
    db.commit()
