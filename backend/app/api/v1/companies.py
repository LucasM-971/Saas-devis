import json
import uuid
from tempfile import SpooledTemporaryFile
from typing import Any, Literal
from urllib.parse import urlsplit
from zipfile import ZipFile

import stripe
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select, update

from app.api.deps import ActiveMembership, CurrentUser, DbSession, require_recent_auth
from app.config import settings
from app.models import (
    AuditLog,
    Company,
    Conversation,
    ConversationPhoto,
    Invoice,
    InvoicePayment,
    Lead,
    Membership,
    Quote,
    RecurringInvoice,
    User,
)
from app.schemas.company import (
    CompanyCreateIn,
    CompanyDetailOut,
    CompanyUpdateIn,
    default_steps,
)
from app.services import audit_service, stripe_billing
from app.services.company_setup import (
    is_known_metier,
    parse_metiers,
    primary_metier,
    sync_service_with_metier,
    sync_services_with_metiers,
)
from app.services.features import has_feature
from app.services.payment_info import (
    PAYMENT_METHODS,
    is_valid_bic,
    is_valid_iban,
    normalize_iban,
    parse_methods,
)
from app.services.permissions import (
    ADMIN_ROLES,
    document_allowed,
    require_admin,
    require_owner_password,
)
from app.services.quote_replies import active_domain
from app.services.slugs import unique_company_slug

router = APIRouter(prefix="/api/v1/companies", tags=["companies"])


def mask_iban(iban: str | None) -> str | None:
    if not iban:
        return iban
    return f"{iban[:4]} •••• •••• {iban[-4:]}"


def serialize_company(company: Company, role: str | None = None) -> CompanyDetailOut:
    # Coordonnées bancaires complètes réservées au propriétaire et aux admins.
    reveal = role in ADMIN_ROLES
    return CompanyDetailOut(
        id=str(company.id),
        publicId=company.public_id,
        name=company.name,
        siret=company.siret,
        address=company.address,
        contactEmail=company.contact_email,
        contactPhone=company.contact_phone,
        defaultVatRate=float(company.default_vat_rate),
        metier=primary_metier(company.metier),
        metiers=parse_metiers(company.metier),
        customActivity=company.custom_activity,
        plan=company.plan,
        legalForm=company.legal_form,
        shareCapital=company.share_capital,
        rcsRm=company.rcs_rm,
        apeCode=company.ape_code,
        vatNumber=company.vat_number,
        vatExempt=company.vat_exempt,
        quoteReminders=company.quote_reminders,
        quoteReminderSteps=company.quote_reminder_steps or default_steps(),
        invoiceReminders=company.invoice_reminders,
        reminderPenalties=company.reminder_penalties,
        insuranceName=company.insurance_name,
        insuranceContract=company.insurance_contract,
        insuranceCoverage=company.insurance_coverage,
        mediatorName=company.mediator_name,
        mediatorUrl=company.mediator_url,
        paymentMethods=parse_methods(company.payment_methods),
        bankHolder=company.bank_holder,
        iban=company.iban if reveal else mask_iban(company.iban),
        bic=company.bic if reveal else None,
        checkPayableTo=company.check_payable_to,
        paymentLinkUrl=company.payment_link_url,
        paymentInstructions=company.payment_instructions,
    )


@router.get("/current", response_model=CompanyDetailOut)
def get_current_company(db: DbSession, membership: ActiveMembership) -> CompanyDetailOut:
    company = db.get(Company, membership.company_id)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    result = serialize_company(company, membership.role)
    result.quoteReplyTracking = bool(active_domain(db))
    return result


@router.patch("/current", response_model=CompanyDetailOut)
def update_current_company(
    payload: CompanyUpdateIn, db: DbSession, membership: ActiveMembership, user: CurrentUser
) -> CompanyDetailOut:
    require_admin(membership)
    company = db.get(Company, membership.company_id, with_for_update=True, populate_existing=True)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")

    if payload.name is not None:
        company.name = payload.name
    if payload.siret is not None:
        company.siret = payload.siret or None
    if payload.address is not None:
        company.address = payload.address or None
    if payload.contactEmail is not None:
        company.contact_email = payload.contactEmail or None
    if payload.contactPhone is not None:
        company.contact_phone = payload.contactPhone or None
    if payload.defaultVatRate is not None:
        company.default_vat_rate = payload.defaultVatRate
    if payload.metiers is not None:
        metiers = list(dict.fromkeys(payload.metiers))
        if any(not is_known_metier(m) for m in metiers):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Métier inconnu")
        company.metier = ",".join(metiers) or None
        sync_services_with_metiers(db, company.id, metiers)
    elif payload.metier is not None:
        if payload.metier and not is_known_metier(payload.metier):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Métier inconnu")
        company.metier = payload.metier or None
        # Le métier définit le service chiffrable par le chat
        if company.metier:
            sync_service_with_metier(db, company.id, company.metier)

    if "customActivity" in payload.model_fields_set:
        company.custom_activity = (payload.customActivity or "").strip() or None

    # Champs vides → NULL
    _LEGAL_TEXT_FIELDS = {
        "legalForm": "legal_form",
        "shareCapital": "share_capital",
        "rcsRm": "rcs_rm",
        "apeCode": "ape_code",
        "vatNumber": "vat_number",
        "insuranceName": "insurance_name",
        "insuranceContract": "insurance_contract",
        "insuranceCoverage": "insurance_coverage",
        "mediatorName": "mediator_name",
        "mediatorUrl": "mediator_url",
    }
    for field, column in _LEGAL_TEXT_FIELDS.items():
        value = getattr(payload, field)
        if value is not None:
            setattr(company, column, value or None)
    payment_fields = (
        "paymentMethods", "bankHolder", "iban", "bic", "checkPayableTo",
        "paymentLinkUrl", "paymentInstructions",
    )
    if any(getattr(payload, field) is not None for field in payment_fields):
        require_owner_password(membership, user, payload.paymentPassword)
        _apply_payment_settings(company, payload)
        audit_service.record(
            db, company_id=company.id, type_="pricing", actor_user_id=user.id,
            action="a modifié les instructions de paiement des nouvelles factures",
            target="Moyens de paiement",
        )
    if payload.vatExempt is not None:
        company.vat_exempt = payload.vatExempt
    if payload.quoteReminderSteps is not None:
        company.quote_reminder_steps = [step.model_dump() for step in payload.quoteReminderSteps]
    if payload.quoteReminders is not None:
        company.quote_reminders = payload.quoteReminders
        if not payload.quoteReminders:
            db.execute(update(Quote).where(
                Quote.company_id == company.id, Quote.reminder_to.is_not(None)
            ).values(reminder_to=None))
    if payload.invoiceReminders is not None:
        company.invoice_reminders = payload.invoiceReminders
    if payload.reminderPenalties is not None:
        company.reminder_penalties = payload.reminderPenalties

    db.commit()
    db.refresh(company)
    return serialize_company(company, membership.role)


def _apply_payment_settings(company: Company, payload: CompanyUpdateIn) -> None:
    unprocessable = status.HTTP_422_UNPROCESSABLE_CONTENT
    for field, column in (
        ("bankHolder", "bank_holder"), ("checkPayableTo", "check_payable_to"),
        ("paymentInstructions", "payment_instructions"),
    ):
        value = getattr(payload, field)
        if value is not None:
            setattr(company, column, value.strip() or None)
    if payload.paymentMethods is not None:
        methods = list(dict.fromkeys(payload.paymentMethods))
        if any(m not in PAYMENT_METHODS for m in methods):
            raise HTTPException(unprocessable, "Moyen de paiement inconnu")
        company.payment_methods = ",".join(methods) or None
    if payload.iban is not None:
        if payload.iban.strip() and not is_valid_iban(payload.iban):
            raise HTTPException(unprocessable, "IBAN invalide")
        company.iban = normalize_iban(payload.iban) or None
    if payload.bic is not None:
        if payload.bic.strip() and not is_valid_bic(payload.bic):
            raise HTTPException(unprocessable, "BIC invalide")
        company.bic = payload.bic.strip().upper() or None
    if payload.paymentLinkUrl is not None:
        url = payload.paymentLinkUrl.strip()
        if url:
            try:
                parts = urlsplit(url)
                valid_url = (
                    parts.scheme == "https" and bool(parts.hostname)
                    and parts.username is None and parts.password is None
                    and not any(char.isspace() or char == "\\" for char in url)
                )
            except ValueError:
                valid_url = False
            if not valid_url:
                raise HTTPException(unprocessable, "Le lien de paiement doit être une URL HTTPS valide")
        company.payment_link_url = url or None
    methods = parse_methods(company.payment_methods)
    if "virement" in methods and not company.iban:
        raise HTTPException(unprocessable, "Renseignez l'IBAN pour accepter le virement")
    if "lien" in methods and not company.payment_link_url:
        raise HTTPException(unprocessable, "Renseignez le lien pour accepter le paiement en ligne")


# Crée un espace entreprise supplémentaire (gate premium : multi_company).
@router.post("", response_model=CompanyDetailOut, status_code=status.HTTP_201_CREATED)
def create_company(
    payload: CompanyCreateIn, db: DbSession, current_user: CurrentUser
) -> CompanyDetailOut:
    # Multi-entreprises réservé à l'offre Pro, sans exception.
    plans = db.scalars(
        select(Company.plan)
        .join(Membership, Membership.company_id == Company.id)
        .where(
            Membership.user_id == current_user.id,
            Membership.role == "owner",
            Membership.status == "active",
            Company.is_active.is_(True),
        )
    ).all()
    if not any(has_feature(p, "multi_company") for p in plans):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Fonctionnalité non incluse : passez à l'offre Pro pour gérer plusieurs entreprises.",
        )

    if payload.metier and not is_known_metier(payload.metier):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Métier inconnu")

    company = Company(
        public_id=str(uuid.uuid4()),
        name=payload.name,
        slug=unique_company_slug(db, payload.name),
        siret=payload.siret,
        address=payload.address,
        contact_email=payload.contactEmail,
        contact_phone=payload.contactPhone,
        metier=payload.metier,
    )
    db.add(company)
    db.flush()
    db.add(Membership(user_id=current_user.id, company_id=company.id, role="owner"))
    if company.metier:
        sync_service_with_metier(db, company.id, company.metier)
    db.commit()
    db.refresh(company)
    return serialize_company(company, "owner")


def _export_fields(obj: Any, fields: str) -> dict[str, Any]:
    return {field: getattr(obj, field) for field in fields.split()}


@router.get("/current/export", response_model=None, dependencies=[Depends(require_recent_auth)])
def export_current_company(
    db: DbSession, membership: ActiveMembership, archive: bool = False,
) -> dict[str, Any] | StreamingResponse:
    require_admin(membership)
    cid = membership.company_id
    company = db.get(Company, cid)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    members = db.execute(
        select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.company_id == cid)
    ).all()
    quotes = db.scalars(select(Quote).where(Quote.company_id == cid)).all()
    invoices = db.scalars(select(Invoice).where(Invoice.company_id == cid)).all()
    photos = db.scalars(select(ConversationPhoto).where(ConversationPhoto.company_id == cid)).all()
    result = {
        "company": serialize_company(company, membership.role).model_dump(),
        "members": [
            {"email": u.email, "first_name": u.first_name, "last_name": u.last_name, "role": m.role}
            for m, u in members
        ],
        "leads": [
            _export_fields(x, "id conversation_id first_name last_name email phone request_text reason status created_at")
            for x in db.scalars(select(Lead).where(Lead.company_id == cid))
        ],
        "conversations": [
            _export_fields(x, "id status transcript extracted_data completed_at last_activity_at created_at")
            for x in db.scalars(select(Conversation).where(Conversation.company_id == cid))
        ],
        "quotes": [
            {
                **_export_fields(q, "id conversation_id reference status customer_first_name "
                    "customer_last_name customer_email customer_phone customer_address site_address "
                    "subtotal total currency tax_rate discount_type discount_value notes valid_until "
                    "execution_delay payment_terms created_at sent_at customer_decision_at customer_rejection_reason"),
                "lines": [_export_fields(line, "id label unit quantity unit_price line_total tax_rate position") for line in q.lines],
            }
            for q in quotes
        ],
        "invoices": [
            _export_fields(x, "id quote_id credited_invoice_id recurring_id reference customer_name customer_address kind status amount issued_on due_on "
                           "paid_on notes sent_at sent_to reminder_count last_reminder_at")
            for x in invoices
        ],
        "invoice_payments": [
            _export_fields(x, "id invoice_id amount paid_on method note created_at")
            for x in db.scalars(select(InvoicePayment).where(InvoicePayment.company_id == cid))
        ],
        "recurring_invoices": [
            _export_fields(x, "id label customer_name customer_email customer_address amount frequency "
                           "next_on end_on due_days auto_send active notes created_at")
            for x in db.scalars(select(RecurringInvoice).where(RecurringInvoice.company_id == cid))
        ],
        "photos": [_export_fields(x, "id conversation_id content_type size created_at") for x in photos],
        "audit_logs": [
            _export_fields(x, "id actor_user_id action entity_type entity_id meta created_at")
            for x in db.scalars(select(AuditLog).where(AuditLog.company_id == cid))
        ],
    }
    if not archive:
        return result

    output = SpooledTemporaryFile(max_size=4 * 1024 * 1024, mode="w+b")
    try:
        with ZipFile(output, "w") as bundle:
            bundle.writestr("donnees.json", json.dumps(result, ensure_ascii=False, default=str))
            for quote in quotes:
                if not document_allowed(db, membership, "quote", quote.id):
                    continue
                for suffix, column in (("emis", "sent_pdf"), ("accepte", "accepted_pdf")):
                    if getattr(quote, column) is not None:
                        bundle.writestr(f"devis/{quote.id}-{suffix}.pdf", getattr(quote, column))
                    db.expire(quote, [column])
            for invoice in invoices:
                if document_allowed(db, membership, "invoice", invoice.id) and invoice.document_pdf is not None:
                    bundle.writestr(f"factures/{invoice.id}.pdf", invoice.document_pdf)
                    db.expire(invoice, ["document_pdf"])
            for photo in photos:
                if not document_allowed(db, membership, "conversation", photo.conversation_id):
                    continue
                bundle.writestr(f"photos/{photo.id}.jpg", photo.data)
                db.expire(photo, ["data"])
        output.seek(0)
    except Exception:
        output.close()
        raise

    def chunks():
        with output:
            while block := output.read(128 * 1024):
                yield block

    return StreamingResponse(
        chunks(), media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="quotra-export.zip"'},
    )


class CompanyDeleteIn(BaseModel):
    confirm: str


# Effacement (RGPD art. 17) : supprime l'entreprise et toutes ses données (cascade).
@router.delete("/current", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_recent_auth)])
def delete_current_company(
    payload: CompanyDeleteIn, db: DbSession, membership: ActiveMembership
) -> None:
    if membership.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Action réservée aux administrateurs")
    company = db.get(Company, membership.company_id, with_for_update=True, populate_existing=True)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    if payload.confirm.strip() != company.name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Confirmation invalide")
    try:
        # D'abord les paiements en attente, puis les abonnements éventuellement créés.
        if stripe_billing.checkout_pending(company):
            raise HTTPException(status.HTTP_409_CONFLICT, "Souscription Stripe en cours")
        if not stripe_billing.subscriptions_closed(company):
            raise HTTPException(status.HTTP_409_CONFLICT, "Résiliez l’abonnement Stripe avant la suppression")
    except stripe.StripeError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Vérification de l’abonnement indisponible") from exc
    if settings.environment == "prod":
        raise HTTPException(409, "Suppression définitive suspendue")
    db.delete(company)
    db.commit()


@router.put("/current/documents/{kind}/{document_id}/members/{member_id}",
            status_code=204, dependencies=[Depends(require_recent_auth)])
def set_document_grant(
    kind: Literal["invoice", "quote", "conversation"], document_id: int,
    member_id: int, allowed: bool, membership: ActiveMembership, db: DbSession,
) -> None:
    from app.models.document_grant import DocumentGrant
    if membership.role != "owner":
        raise HTTPException(403, "Opération réservée au propriétaire.")
    member = db.get(Membership, member_id, with_for_update=True)
    model = {"invoice": Invoice, "quote": Quote, "conversation": Conversation}[kind]
    document = db.get(model, document_id)
    if (not member or member.company_id != membership.company_id or not document
            or document.company_id != membership.company_id):
        raise HTTPException(404, "Dossier introuvable")
    grant = db.get(DocumentGrant, (member_id, kind, document_id))
    if allowed:
        if member.status != "active" or member.role not in ("admin", "member"):
            raise HTTPException(403, "Adhésion non autorisée")
        if not grant:
            db.add(DocumentGrant(company_id=membership.company_id, membership_id=member_id,
                                 kind=kind, document_id=document_id))
    elif grant:
        db.delete(grant)
    audit_service.record(db, company_id=membership.company_id, type_="member",
                         actor_user_id=membership.user_id, action="a accordé un accès" if allowed else "a retiré un accès",
                         target=f"{kind} {document_id} / adhésion {member_id}")
    db.commit()
