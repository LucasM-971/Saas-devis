"""Notifications privées des réponses reçues, groupées par devis."""

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, case, func, select
from sqlalchemy.dialects.mysql import insert
from sqlalchemy.orm import Session

from app.models import Membership, Quote
from app.models.document_grant import DocumentGrant
from app.models.quote import QuoteReply, QuoteReplyRead
from app.services.permissions import WRITER_ROLES, document_allowed


class ReadReceipt(BaseModel):
    lastReplyId: int = Field(gt=0, le=2**64 - 1)


def notifications(db: Session, member: Membership) -> dict:
    if member.role not in WRITER_ROLES:
        return {"unreadCount": 0, "items": []}

    # Utiliser l'ordre d'import, même si un e-mail plus ancien arrive tardivement.
    seen = func.coalesce(QuoteReplyRead.last_reply_id, 0)
    summary = (
        select(
            Quote.id.label("quote_id"),
            func.max(QuoteReply.id).label("latest"),
            func.sum(case((QuoteReply.id > seen, 1), else_=0)).label("unread"),
        )
        .join(QuoteReply, QuoteReply.quote_id == Quote.id)
        .outerjoin(
            QuoteReplyRead,
            and_(
                QuoteReplyRead.quote_id == Quote.id,
                QuoteReplyRead.membership_id == member.id,
            ),
        )
        .where(Quote.company_id == member.company_id, QuoteReply.kind == "client")
        .group_by(Quote.id)
    )
    if member.role != "owner":
        summary = summary.join(
            DocumentGrant,
            and_(
                DocumentGrant.membership_id == member.id,
                DocumentGrant.company_id == member.company_id,
                DocumentGrant.kind == "quote",
                DocumentGrant.document_id == Quote.id,
            ),
        )
    threads = summary.subquery()
    # Le badge couvre également les conversations au-delà des 30 aperçus.
    rows = db.execute(
        select(
            threads.c.quote_id,
            threads.c.latest,
            threads.c.unread,
            func.sum(threads.c.unread).over().label("total"),
            Quote.reference,
            Quote.customer_first_name,
            Quote.customer_last_name,
            Quote.customer_email,
            QuoteReply.sender,
            QuoteReply.received_at,
            func.left(QuoteReply.body, 160).label("preview"),
        )
        .select_from(threads)
        .join(Quote, Quote.id == threads.c.quote_id)
        .join(QuoteReply, QuoteReply.id == threads.c.latest)
        .order_by((threads.c.unread > 0).desc(), threads.c.latest.desc())
        .limit(30)
    ).all()
    return {
        "unreadCount": int(rows[0].total) if rows else 0,
        "items": [
            {
                "quoteId": str(row.quote_id),
                "reference": row.reference,
                "clientName": " ".join(
                    filter(None, [row.customer_first_name, row.customer_last_name])
                )
                or row.sender,
                "clientEmail": row.customer_email,
                "lastReplyId": str(row.latest),
                "unreadCount": int(row.unread),
                "preview": " ".join(row.preview.split()),
                "receivedAt": row.received_at.isoformat() + "Z",
            }
            for row in rows
        ],
    }


def mark_read(db: Session, member: Membership, quote_id: int, reply_id: int) -> None:
    found = db.scalar(
        select(QuoteReply.id)
        .join(Quote, Quote.id == QuoteReply.quote_id)
        .where(
            Quote.company_id == member.company_id,
            Quote.id == quote_id,
            QuoteReply.id == reply_id,
            QuoteReply.kind == "client",
        )
    )
    if not found or not document_allowed(db, member, "quote", quote_id):
        raise HTTPException(404, "Réponse introuvable")
    # Une lecture dans un autre onglet ne peut pas faire reculer le curseur.
    stmt = insert(QuoteReplyRead).values(
        membership_id=member.id, quote_id=quote_id, last_reply_id=reply_id
    )
    db.execute(
        stmt.on_duplicate_key_update(
            last_reply_id=func.greatest(QuoteReplyRead.last_reply_id, reply_id)
        )
    )
    db.commit()
