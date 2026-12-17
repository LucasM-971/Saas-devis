"""Fil e-mail du devis. Le destinataire est toujours issu du devis envoyé."""

import re
import smtplib
from html import escape
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.email.sender import EmailNotConfigured, send_email
from app.models import Company, Quote, User
from app.models.quote import QuoteReply
from app.services import audit_service, quote_links
from app.services.quote_replies import new_address
from app.services.send_caps import reserve_email


class ReplyIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    subject: str = Field(min_length=1, max_length=150, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=10000)
    requestId: UUID


def serialize_message(row: QuoteReply) -> dict:
    return {
        "id": str(row.id),
        "kind": row.kind,
        "sender": row.sender,
        "subject": row.subject,
        "body": row.body,
        "receivedAt": row.received_at.isoformat() + "Z",
    }


def send_reply(db: Session, quote: Quote, user: User, payload: ReplyIn) -> dict:
    # Le verrou du devis est acquis par la route avant le contrôle des doublons.
    key = f"reply:{quote.id}:{payload.requestId.hex}"
    existing = db.scalar(
        select(QuoteReply).where(QuoteReply.provider_id == key).with_for_update()
    )
    if existing:
        if existing.subject != payload.subject or existing.body != payload.body:
            raise HTTPException(409, "Cet identifiant correspond à un autre message")
        return serialize_message(existing)
    if not quote.sent_at or not quote.customer_email or quote.email_status != "sent":
        raise HTTPException(409, "Envoyez d’abord le devis par e-mail")
    company = db.get(Company, quote.company_id)
    quote.reply_address = quote.reply_address or new_address(db)
    parent = db.scalar(
        select(QuoteReply.message_id)
        .where(QuoteReply.quote_id == quote.id, QuoteReply.kind == "client")
        .order_by(QuoteReply.received_at.desc(), QuoteReply.id.desc())
        .limit(1)
    )
    if not parent or not re.fullmatch(r"<[^<>\s@]+@[^<>\s@]+>", parent):
        parent = None
    sender = " ".join(filter(None, [user.first_name, user.last_name])) or user.email
    row = QuoteReply(
        quote_id=quote.id,
        kind="reply",
        sender=sender[:255],
        subject=payload.subject,
        body=payload.body,
        provider_id=key,
        received_at=quote_links.utc_now(),
    )
    db.add(row)
    audit_service.record(
        db,
        company_id=quote.company_id,
        type_="quote",
        action="a envoyé un message au client pour le devis",
        target=quote.reference,
        actor_user_id=user.id,
    )
    db.flush()
    reserve_email(quote.company_id)
    body = escape(payload.body).replace("\n", "<br>")
    try:
        send_email(
            to=quote.customer_email,
            subject=payload.subject,
            html=f'<div style="font:16px/1.6 sans-serif">{body}</div>',
            reply_to=quote.reply_address or company.contact_email or user.email,
            in_reply_to=parent,
        )
    except EmailNotConfigured as exc:
        raise HTTPException(
            503, "Envoi d'e-mails non configuré sur ce serveur (SMTP)."
        ) from exc
    except (smtplib.SMTPException, OSError) as exc:
        raise HTTPException(
            502,
            "L'envoi de l'e-mail a échoué. Vérifiez l'adresse du client ou réessayez.",
        ) from exc
    db.commit()
    db.refresh(row)
    return serialize_message(row)
