"""Lecture Resend limitée aux alias aléatoires émis par cette instance."""

import logging
import re
import secrets
import time
from datetime import UTC, datetime, timedelta
from email.utils import parseaddr
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session, lazyload

from app.email.sender import _html_to_text
from app.models import Quote
from app.models.quote import QuoteInbox, QuoteReply
from app.services import audit_service, quote_links

log = logging.getLogger("devis.reponses")


def active_domain(db: Session) -> str | None:
    inbox = db.get(QuoteInbox, 1, populate_existing=True)
    if inbox and inbox.checked_at >= quote_links.utc_now() - timedelta(minutes=5):
        return inbox.domain
    return None


def new_address(db: Session) -> str | None:
    domain = active_domain(db)
    return f"devis-{secrets.token_hex(16)}@{domain}" if domain else None


def timestamp(item: dict) -> datetime:
    return (
        datetime.fromisoformat(item["created_at"]).astimezone(UTC).replace(tzinfo=None)
    )


def addresses(item: dict) -> set[str]:
    return {parseaddr(a)[1].lower() for a in item.get("to") or []}


def store_reply(db: Session, address: str, item: dict) -> bool:
    quote = db.scalar(
        select(Quote)
        .where(Quote.reply_address == address)
        .options(lazyload(Quote.lines))
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not quote or db.scalar(
        select(QuoteReply.id).where(QuoteReply.provider_id == item["id"])
    ):
        return False
    sender = parseaddr(item["from"])[1].lower()
    auth = item.get("authentication") or {}
    headers = {
        k.lower(): str(v).lower() for k, v in (item.get("headers") or {}).items()
    }
    received = timestamp(item)
    if (
        address not in addresses(item)
        or not sender
        or sender != (quote.customer_email or "").strip().lower()
        or not quote.sent_at
        or received < quote.sent_at - timedelta(minutes=5)
        or auth.get("dmarc") == "fail"
        or (auth.get("spf") == "fail" and auth.get("dkim") != "pass")
        or headers.get("auto-submitted", "no") != "no"
        or headers.get("precedence") in ("bulk", "list", "junk")
        or "x-autoreply" in headers
        or "x-autorespond" in headers
        or headers.get("return-path") == "<>"
        or re.match(
            r"^(automatic reply|out of office|réponse automatique|absence du bureau)\s*[:：]",
            item.get("subject") or "",
            re.IGNORECASE,
        )
    ):
        log.info("Réponse ignorée pour le devis %s", quote.id)
        return False
    body = (item.get("text") or "").strip() or _html_to_text(item.get("html") or "")
    if len(body) > 15000:
        body = body[:15000] + "\n[Message tronqué]"
    db.add(
        QuoteReply(
            quote_id=quote.id,
            provider_id=item["id"],
            message_id=(item.get("message_id") or "")[:500] or None,
            sender=sender,
            subject=(item.get("subject") or "")[:500],
            body=body or "[E-mail sans texte]",
            received_at=received,
        )
    )
    quote.reminder_to = None
    quote.email_reply_count += 1
    audit_service.record(
        db,
        company_id=quote.company_id,
        type_="quote",
        actor="Client",
        action="a répondu par e-mail au devis",
        target=quote.reference,
    )
    return True


def sync(db: Session, client: httpx.Client, domain: str) -> int:
    # Recouvrement pour les messages indexés tardivement et les envois en cours.
    started = quote_links.utc_now()
    previous = db.get(QuoteInbox, 1)
    if previous and previous.domain != domain:
        raise ValueError("Changement de domaine de réception")
    since = (previous.checked_at if previous else started) - timedelta(minutes=10)
    db.rollback()
    params = {"limit": 100}
    count = 0
    while True:
        page = client.get("/emails/receiving", params=params).raise_for_status().json()
        rows = page["data"]
        for item in rows:
            if timestamp(item) < since:
                continue
            aliases = [
                a
                for a in addresses(item)
                if a.endswith("@" + domain)
                and re.fullmatch(r"devis-[a-f0-9]{32}", a.split("@")[0])
            ]
            if len(aliases) != 1:
                continue
            address = aliases[0]
            with db.begin():
                if not db.scalar(
                    select(Quote.id).where(Quote.reply_address == address)
                ):
                    continue
                if db.scalar(
                    select(QuoteReply.id).where(QuoteReply.provider_id == item["id"])
                ):
                    continue
            time.sleep(0.55)
            key = str(UUID(item["id"]))
            detail = client.get(f"/emails/receiving/{key}").raise_for_status().json()
            if detail["id"] != key:
                raise ValueError("Message Resend incohérent")
            with db.begin():
                added = store_reply(db, address, detail)
                count += int(added)
            if added:
                from app.api.v1.push import notify_quote

                with db.begin():
                    notify_quote(
                        db,
                        db.scalar(select(Quote).where(Quote.reply_address == address)),
                    )
        if not page["has_more"] or not rows or timestamp(rows[-1]) < since:
            break
        params["after"] = rows[-1]["id"]
        time.sleep(0.55)
    with db.begin():
        db.merge(QuoteInbox(id=1, domain=domain, checked_at=started))
    return count


def consume_events(db, client):
    from app.api.v1.push import notify_quote
    from app.models.quote import InboundEvent

    keys = db.scalars(select(InboundEvent.id).limit(10)).all()
    db.rollback()
    for key in keys:
        detail = client.get(f"/emails/receiving/{key}").raise_for_status().json()
        with db.begin():
            event = db.get(InboundEvent, key, with_for_update=True)
            if not event:
                continue
            alias = db.scalar(
                select(Quote.reply_address)
                .where(Quote.reply_address.in_(addresses(detail)))
                .limit(1)
            )
            added = alias and store_reply(db, alias, detail)
            db.delete(event)
        if added:
            with db.begin():
                notify_quote(
                    db, db.scalar(select(Quote).where(Quote.reply_address == alias))
                )
