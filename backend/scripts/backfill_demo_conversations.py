"""Rattache une transcription à chaque devis de l'entreprise démo qui n'en a pas.

Idempotent : n'écrit rien pour les devis déjà liés à une conversation.
Usage : python -m scripts.backfill_demo_conversations
"""

import uuid
from datetime import datetime

from sqlalchemy import select

from app.config import settings
from app.database import SessionLocal
from app.models import Conversation, Membership, Quote, User
from scripts.seed import _generic_quote_conv


def run() -> None:
    db = SessionLocal()
    try:
        demo = db.scalar(select(User).where(User.email == settings.demo_account_email))
        if demo is None:
            print("Compte démo introuvable.")
            return
        company_ids = db.scalars(
            select(Membership.company_id).where(Membership.user_id == demo.id)
        ).all()
        quotes = db.scalars(
            select(Quote).where(Quote.company_id.in_(company_ids), Quote.conversation_id.is_(None))
        ).all()
        for quote in quotes:
            lines = [(l.label, float(l.quantity), float(l.unit_price), l.unit) for l in quote.lines]
            when = quote.created_at or datetime.now()
            conv = Conversation(
                company_id=quote.company_id,
                session_uid=str(uuid.uuid4()),
                transcript=_generic_quote_conv(
                    quote.customer_first_name or "Client",
                    quote.customer_last_name or "",
                    quote.customer_email,
                    lines,
                ),
                status="completed",
                created_at=when,
                completed_at=when,
            )
            db.add(conv)
            db.flush()
            quote.conversation_id = conv.id
        db.commit()
        print(f"{len(quotes)} transcription(s) ajoutée(s).")
    finally:
        db.close()


if __name__ == "__main__":
    run()
