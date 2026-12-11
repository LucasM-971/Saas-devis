import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select

from app.api.deps import ActiveMembership, CurrentUser, DbSession
from app.models import AuditLog, Company, Conversation, Lead, Membership, Quote, User
from app.schemas.company import CompanyCreateIn, CompanyDetailOut, CompanyUpdateIn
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
from app.services.permissions import require_admin
from app.services.slugs import unique_company_slug

router = APIRouter(prefix="/api/v1/companies", tags=["companies"])


def serialize_company(company: Company) -> CompanyDetailOut:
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
        invoiceReminders=company.invoice_reminders,
        insuranceName=company.insurance_name,
        insuranceContract=company.insurance_contract,
        insuranceCoverage=company.insurance_coverage,
        mediatorName=company.mediator_name,
        mediatorUrl=company.mediator_url,
        paymentMethods=parse_methods(company.payment_methods),
        bankHolder=company.bank_holder,
        iban=company.iban,
        bic=company.bic,
        checkPayableTo=company.check_payable_to,
        paymentLinkUrl=company.payment_link_url,
        paymentInstructions=company.payment_instructions,
    )


@router.get("/current", response_model=CompanyDetailOut)
def get_current_company(db: DbSession, membership: ActiveMembership) -> CompanyDetailOut:
    company = db.get(Company, membership.company_id)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    return serialize_company(company)


@router.patch("/current", response_model=CompanyDetailOut)
def update_current_company(
    payload: CompanyUpdateIn, db: DbSession, membership: ActiveMembership
) -> CompanyDetailOut:
    require_admin(membership)
    company = db.get(Company, membership.company_id)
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
        "bankHolder": "bank_holder",
        "checkPayableTo": "check_payable_to",
        "paymentInstructions": "payment_instructions",
    }
    for field, column in _LEGAL_TEXT_FIELDS.items():
        value = getattr(payload, field)
        if value is not None:
            setattr(company, column, value or None)
    _apply_payment_settings(company, payload)
    if payload.vatExempt is not None:
        company.vat_exempt = payload.vatExempt
    if payload.invoiceReminders is not None:
        company.invoice_reminders = payload.invoiceReminders

    db.commit()
    db.refresh(company)
    return serialize_company(company)


def _apply_payment_settings(company: Company, payload: CompanyUpdateIn) -> None:
    unprocessable = status.HTTP_422_UNPROCESSABLE_CONTENT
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
        if url and not url.startswith("https://"):
            raise HTTPException(unprocessable, "Le lien de paiement doit commencer par https://")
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
    # Multi-entreprises réservé à l'offre Entreprise, sans exception.
    plans = db.scalars(
        select(Company.plan)
        .join(Membership, Membership.company_id == Company.id)
        .where(
            Membership.user_id == current_user.id,
            Membership.role == "owner",
            Company.is_active.is_(True),
        )
    ).all()
    if not any(has_feature(p, "multi_company") for p in plans):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Fonctionnalité non incluse : passez à l'offre Entreprise pour gérer plusieurs entreprises.",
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
    return serialize_company(company)


def _row(obj: Any, exclude: tuple[str, ...] = ()) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for col in obj.__table__.columns:
        if col.key in exclude:
            continue
        value = getattr(obj, col.key)
        out[col.key] = value if value is None or isinstance(value, (int, bool, str, dict, list)) else str(value)
    return out


# Portabilité (RGPD art. 20) : toutes les données de l'entreprise en JSON.
@router.get("/current/export")
def export_current_company(db: DbSession, membership: ActiveMembership) -> dict[str, Any]:
    require_admin(membership)
    cid = membership.company_id
    company = db.get(Company, cid)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    members = db.execute(
        select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.company_id == cid)
    ).all()
    quotes = db.scalars(select(Quote).where(Quote.company_id == cid)).all()
    return {
        "company": _row(company),
        "members": [
            {"email": u.email, "first_name": u.first_name, "last_name": u.last_name, "role": m.role}
            for m, u in members
        ],
        "leads": [_row(x) for x in db.scalars(select(Lead).where(Lead.company_id == cid))],
        "conversations": [
            _row(x, exclude=("flow_state",))
            for x in db.scalars(select(Conversation).where(Conversation.company_id == cid))
        ],
        "quotes": [
            {**_row(q, exclude=("sent_pdf",)), "lines": [_row(line) for line in q.lines]}
            for q in quotes
        ],
        "audit_logs": [_row(x) for x in db.scalars(select(AuditLog).where(AuditLog.company_id == cid))],
    }


class CompanyDeleteIn(BaseModel):
    confirm: str


# Effacement (RGPD art. 17) : supprime l'entreprise et toutes ses données (cascade).
@router.delete("/current", status_code=status.HTTP_204_NO_CONTENT)
def delete_current_company(
    payload: CompanyDeleteIn, db: DbSession, membership: ActiveMembership
) -> None:
    if membership.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Action réservée aux administrateurs")
    company = db.get(Company, membership.company_id)
    if company is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entreprise introuvable")
    if payload.confirm.strip() != company.name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Confirmation invalide")
    db.delete(company)
    db.commit()
