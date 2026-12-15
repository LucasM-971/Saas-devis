"""Factures récurrentes : modèles émis automatiquement chaque mois, trimestre ou année."""

from datetime import date
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select

from app.api.deps import ActiveMembership, DbSession
from app.models import Company, RecurringInvoice
from app.services import audit_service
from app.models import User
from app.services.permissions import authorize_sender, sender_active, require_writer
from app.services.recurring_invoices import issue_invoice

router = APIRouter(prefix="/api/v1/recurring-invoices", tags=["invoices"])

_FREQ_TO_EN = {"mensuelle": "monthly", "trimestrielle": "quarterly", "annuelle": "yearly"}
_FREQ_TO_FR = {v: k for k, v in _FREQ_TO_EN.items()}
Frequency = Literal["mensuelle", "trimestrielle", "annuelle"]


class RecurringOut(BaseModel):
    id: str
    label: str
    clientName: str
    clientEmail: str | None = None
    clientAddress: str | None = None
    amount: float
    frequency: Frequency
    nextOn: str
    endOn: str | None = None
    dueDays: int
    autoSend: bool
    active: bool
    notes: str | None = None


class RecurringIn(BaseModel):
    label: str = Field(min_length=2, max_length=200)
    clientName: str = Field(min_length=1, max_length=200)
    clientEmail: EmailStr | None = None
    clientAddress: str | None = Field(default=None, max_length=255)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2, allow_inf_nan=False)
    frequency: Frequency = "mensuelle"
    nextOn: date
    endOn: date | None = None
    dueDays: int = Field(default=30, ge=0, le=60)  # L441-10 : 60 jours au plus
    autoSend: bool = False
    active: bool = True
    notes: str | None = Field(default=None, max_length=2000)


def _out(r: RecurringInvoice) -> RecurringOut:
    return RecurringOut(
        id=str(r.id), label=r.label, clientName=r.customer_name, clientEmail=r.customer_email,
        clientAddress=r.customer_address, amount=float(r.amount),
        frequency=_FREQ_TO_FR[r.frequency], nextOn=r.next_on.isoformat(),
        endOn=r.end_on.isoformat() if r.end_on else None, dueDays=r.due_days,
        autoSend=r.auto_send, active=r.active, notes=r.notes,
    )


def _apply(r: RecurringInvoice, body: RecurringIn) -> None:
    if body.endOn and body.endOn < body.nextOn:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La fin précède la prochaine émission")
    if body.autoSend and not body.clientEmail:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "L'envoi automatique demande l'e-mail du client")
    r.label = body.label.strip()
    r.customer_name = body.clientName.strip()
    r.customer_email = body.clientEmail
    r.customer_address = body.clientAddress
    r.amount = body.amount.quantize(Decimal("0.01"))
    r.frequency = _FREQ_TO_EN[body.frequency]
    r.next_on = body.nextOn
    r.end_on = body.endOn
    r.due_days = body.dueDays
    r.auto_send = body.autoSend
    r.active = body.active
    r.notes = body.notes


def _get(db, rid: int, company_id: int) -> RecurringInvoice:
    r = db.scalar(select(RecurringInvoice).where(
        RecurringInvoice.id == rid, RecurringInvoice.company_id == company_id
    ).with_for_update())
    if r is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Facture récurrente introuvable")
    return r


@router.get("", response_model=list[RecurringOut])
def list_recurring(db: DbSession, membership: ActiveMembership) -> list[RecurringOut]:
    rows = db.scalars(
        select(RecurringInvoice)
        .where(RecurringInvoice.company_id == membership.company_id)
        .order_by(RecurringInvoice.active.desc(), RecurringInvoice.next_on)
    )
    return [_out(r) for r in rows]


@router.post("", response_model=RecurringOut, status_code=status.HTTP_201_CREATED)
def create_recurring(body: RecurringIn, db: DbSession, membership: ActiveMembership) -> RecurringOut:
    require_writer(membership)
    if body.nextOn < date.today():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La première émission ne peut pas être passée")
    r = RecurringInvoice(company_id=membership.company_id, created_by=membership.user_id)
    if body.active:
        authorize_sender(r, db.get(User, membership.user_id))
    _apply(r, body)
    db.add(r)
    db.flush()
    audit_service.record(
        db, company_id=membership.company_id, type_="quote", actor_user_id=membership.user_id,
        action="a créé la facture récurrente", target=r.label,
    )
    db.commit()
    return _out(r)


@router.put("/{rid}", response_model=RecurringOut)
def update_recurring(rid: int, body: RecurringIn, db: DbSession, membership: ActiveMembership) -> RecurringOut:
    require_writer(membership)
    r = _get(db, rid, membership.company_id)
    if body.active:
        authorize_sender(r, db.get(User, membership.user_id))
    _apply(r, body)
    audit_service.record(
        db, company_id=membership.company_id, type_="quote", actor_user_id=membership.user_id,
        action="a modifié la facture récurrente", target=r.label,
    )
    db.commit()
    return _out(r)


@router.delete("/{rid}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recurring(rid: int, db: DbSession, membership: ActiveMembership) -> None:
    # Les factures déjà émises restent (recurring_id passe à NULL).
    require_writer(membership)
    r = _get(db, rid, membership.company_id)
    audit_service.record(
        db, company_id=membership.company_id, type_="quote", actor_user_id=membership.user_id,
        action="a supprimé la facture récurrente", target=r.label,
    )
    db.delete(r)
    db.commit()


# Émet tout de suite l'échéance en cours (sans attendre le passage quotidien).
@router.post("/{rid}/issue", status_code=status.HTTP_201_CREATED)
def issue_now(rid: int, db: DbSession, membership: ActiveMembership) -> dict:
    require_writer(membership)
    company = db.get(Company, membership.company_id, with_for_update=True)
    r = _get(db, rid, membership.company_id)
    if not r.active or not sender_active(db, r):
        raise HTTPException(status.HTTP_409_CONFLICT, "Cette facture récurrente est en pause")
    from app.services.recurring_invoices import add_period

    today = date.today()
    invoice = issue_invoice(db, r, company, today)
    # Émission anticipée de la prochaine échéance (ou rattrapage des échéances passées).
    anchor = r.next_on.day
    nxt = add_period(r.next_on, r.frequency, anchor)
    while nxt <= today:
        nxt = add_period(nxt, r.frequency, anchor)
    r.next_on = nxt
    if r.end_on and r.next_on > r.end_on:
        r.active = False
    db.commit()
    return {"invoiceId": str(invoice.id), "reference": invoice.reference, "recurring": _out(r).model_dump()}
