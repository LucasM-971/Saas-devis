from typing import Literal

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, or_, select

from app.api.deps import ActiveMembership, DbSession
from app.models import Conversation, Lead, Quote
from app.schemas.lead import LeadOut
from app.services import audit_service
from app.services.permissions import require_writer
from app.services.quota import quota_for_creation
from app.services.references import next_quote_reference

router = APIRouter(prefix="/api/v1/leads", tags=["leads"])


def _serialize(lead: Lead) -> LeadOut:
    return LeadOut(
        id=str(lead.id),
        name=" ".join(p for p in [lead.first_name, lead.last_name] if p) or (lead.email or "Prospect"),
        email=lead.email,
        phone=lead.phone,
        source="Widget — site web",
        createdAt=lead.created_at.date().isoformat(),
        conversationId=str(lead.conversation_id) if lead.conversation_id else None,
        quoteId=str(lead.quote_id) if lead.quote_id else None,
    )


@router.get("", response_model=list[LeadOut])
def list_leads(db: DbSession, membership: ActiveMembership) -> list[LeadOut]:
    leads = db.scalars(
        select(Lead).where(Lead.company_id == membership.company_id).order_by(Lead.created_at.desc())
    ).all()
    return [_serialize(lead) for lead in leads]


@router.get("/page")
def lead_page(
    db: DbSession, membership: ActiveMembership,
    page: int = Query(1, ge=1), search: str = Query("", max_length=255),
    state: Literal["tous", "convertis", "a_traiter"] = "tous",
):
    scope = Lead.company_id == membership.company_id
    count, converted = db.execute(select(func.count(), func.count(Lead.quote_id))
                                  .select_from(Lead).where(scope)).one()
    conditions = [scope]
    if state != "tous":
        conditions.append(Lead.quote_id.is_not(None) if state == "convertis" else Lead.quote_id.is_(None))
    if needle := search.strip():
        name = func.concat_ws(" ", Lead.first_name, Lead.last_name)
        conditions.append(or_(name.contains(needle, autoescape=True), Lead.email.contains(needle, autoescape=True)))
    total = db.scalar(select(func.count()).select_from(Lead).where(*conditions))
    size = 10
    page = min(page, max(1, (total + size - 1) // size))
    records = db.scalars(select(Lead).where(*conditions).order_by(Lead.created_at.desc(), Lead.id.desc())
                         .offset((page - 1) * size).limit(size))
    return dict(items=[_serialize(lead) for lead in records], page=page, pageSize=size, total=total,
                stats=dict(total=count, convertis=converted, aTraiter=count - converted,
                           tauxConversion=converted / count if count else 0))


# Convertit un prospect en devis brouillon vide (même quota que POST /quotes).
@router.post("/{lead_id}/convert", response_model=LeadOut)
def convert_lead(lead_id: int, db: DbSession, membership: ActiveMembership) -> LeadOut:
    require_writer(membership)
    quota = quota_for_creation(db, membership.company_id)
    lead = db.scalar(select(Lead).where(
        Lead.id == lead_id, Lead.company_id == membership.company_id
    ).with_for_update())
    if lead is None or lead.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Prospect introuvable")
    if lead.quote_id is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Prospect déjà converti")

    if quota.exhausted:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"Quota atteint ({quota.limit} devis/mois en plan gratuit). "
            "Passez à une offre supérieure pour créer plus de devis ce mois-ci.",
        )

    quote = Quote(
        company_id=membership.company_id,
        conversation_id=lead.conversation_id,
        reference=next_quote_reference(db, membership.company_id),
        customer_first_name=lead.first_name,
        customer_last_name=lead.last_name,
        customer_email=lead.email,
        customer_phone=lead.phone,
        status="draft",
        created_by=membership.user_id,
    )
    db.add(quote)
    db.flush()
    lead.quote_id = quote.id
    lead.status = "converted"
    audit_service.record(
        db, company_id=membership.company_id, type_="lead",
        action="a converti le prospect en devis", target=quote.reference,
        actor_user_id=membership.user_id,
    )
    db.commit()
    db.refresh(lead)
    return _serialize(lead)


# Droit à l'effacement (RGPD art. 17) : prospect + conversation + devis non envoyé.
# Un devis déjà envoyé ou accepté est conservé (pièce commerciale) mais détaché.
@router.delete("/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_lead(lead_id: int, db: DbSession, membership: ActiveMembership) -> None:
    require_writer(membership)
    lead = db.get(Lead, lead_id)
    if lead is None or lead.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Prospect introuvable")
    if lead.quote_id is not None:
        quote = db.get(Quote, lead.quote_id)
        if quote is not None and quote.status in ("draft", "pending", "validated"):
            db.delete(quote)
    if lead.conversation_id is not None:
        conversation = db.get(Conversation, lead.conversation_id)
        if conversation is not None:
            db.delete(conversation)
    db.delete(lead)
    audit_service.record(
        db, company_id=membership.company_id, type_="lead",
        action="a supprimé les données d'un prospect", target=f"prospect #{lead_id}",
        actor_user_id=membership.user_id,
    )
    db.commit()
