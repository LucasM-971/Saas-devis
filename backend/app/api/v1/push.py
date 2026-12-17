"""Abonnements Web Push par appareil."""

import hashlib
import json
import re
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field
from pywebpush import WebPushException, webpush
from sqlalchemy import delete, select
from sqlalchemy.dialects.mysql import insert

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.models.quote import PushDevice

router = APIRouter(prefix="/api/v1/push")


class Device(BaseModel):
    endpoint: str = Field(max_length=2048)


class Subscription(Device):
    keys: dict[str, str]


def fingerprint(endpoint):
    return hashlib.sha256(endpoint.encode()).hexdigest()


def deliver(device, quote=None):
    webpush(
        subscription_info=json.loads(device.subscription),
        data=json.dumps(
            {
                "title": "Quottra",
                "body": "Nouvelle réponse à un devis"
                if quote
                else "Notifications activées",
                "quoteId": str(quote.id) if quote else None,
                "companyId": str(quote.company_id) if quote else None,
            }
        ),
        vapid_private_key=settings.vapid_private_key,
        vapid_claims={"sub": settings.vapid_contact},
        ttl=3600,
        timeout=6,
    )


@router.get("/config")
def config(user: CurrentUser, db: DbSession):
    devices = db.scalars(select(PushDevice).where(PushDevice.user_id == user.id))
    return {
        "publicKey": settings.vapid_public_key or None,
        "endpoints": [json.loads(d.subscription)["endpoint"] for d in devices],
    }


@router.post("/subscribe", status_code=204)
def subscribe(item: Subscription, user: CurrentUser, db: DbSession):
    url = urlsplit(item.endpoint)
    if not settings.vapid_private_key:
        raise HTTPException(503, "Push indisponible")
    if url.scheme != "https" or not re.fullmatch(
        r"(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)",
        url.netloc,
    ):
        raise HTTPException(422, "Service push inconnu")
    if not re.fullmatch(
        r"[A-Za-z0-9_-]{87}=?", item.keys.get("p256dh", "")
    ) or not re.fullmatch(r"[A-Za-z0-9_-]{22}={0,2}", item.keys.get("auth", "")):
        raise HTTPException(422, "Clés invalides")
    data = json.dumps(
        {
            "endpoint": item.endpoint,
            "keys": {k: item.keys[k] for k in ("auth", "p256dh")},
        }
    )
    stmt = insert(PushDevice).values(
        id=fingerprint(item.endpoint), user_id=user.id, subscription=data
    )
    db.execute(stmt.on_duplicate_key_update(user_id=user.id, subscription=data))
    db.commit()
    return Response(status_code=204)


@router.post("/unsubscribe", status_code=204)
def unsubscribe(item: Device, user: CurrentUser, db: DbSession):
    db.execute(
        delete(PushDevice).where(
            PushDevice.id == fingerprint(item.endpoint), PushDevice.user_id == user.id
        )
    )
    db.commit()
    return Response(status_code=204)


@router.post("/test", status_code=204)
def test_device(item: Device, user: CurrentUser, db: DbSession):
    device = db.get(PushDevice, fingerprint(item.endpoint))
    if not device or device.user_id != user.id:
        raise HTTPException(404)
    try:
        deliver(device)
    except WebPushException as exc:
        raise HTTPException(502, "Notification indisponible") from exc
    return Response(status_code=204)


def notify_quote(db, quote):
    from app.models import Membership, User
    from app.services.permissions import document_allowed

    rows = db.execute(
        select(PushDevice, Membership)
        .join(User, User.id == PushDevice.user_id)
        .join(Membership, Membership.user_id == User.id)
        .where(
            User.is_active.is_(True),
            Membership.company_id == quote.company_id,
            Membership.status == "active",
        )
    ).all()
    for device, member in rows:
        if document_allowed(db, member, "quote", quote.id):
            try:
                deliver(device, quote)
            except WebPushException as exc:
                if exc.response is not None and exc.response.status_code in (404, 410):
                    db.delete(device)


@router.get("/events")
def events(companyId: int, user: CurrentUser, db: DbSession):
    import asyncio

    from fastapi.responses import StreamingResponse

    from app.database import SessionLocal
    from app.models import Membership, Quote
    from app.models.quote import QuoteReply

    uid = user.id

    def latest():
        with SessionLocal() as session:
            member = session.scalar(
                select(Membership).where(
                    Membership.user_id == uid,
                    Membership.company_id == companyId,
                    Membership.status == "active",
                )
            )
            if not member:
                return None
            query = (
                select(QuoteReply.id)
                .join(Quote, Quote.id == QuoteReply.quote_id)
                .where(Quote.company_id == companyId, QuoteReply.kind == "client")
            )
            if member.role != "owner":
                from app.models.document_grant import DocumentGrant

                if member.role not in ("admin", "member"):
                    return None
                query = query.join(
                    DocumentGrant,
                    (DocumentGrant.document_id == Quote.id)
                    & (DocumentGrant.kind == "quote")
                    & (DocumentGrant.membership_id == member.id)
                    & (DocumentGrant.company_id == companyId),
                )
            return session.scalar(query.order_by(QuoteReply.id.desc()).limit(1)) or 0

    db.close()

    async def stream():
        previous = None
        for index in range(60):
            value = await asyncio.to_thread(latest)
            if value is None:
                break
            if value != previous:
                yield "data: refresh\n\n"
            elif index % 5 == 0:
                yield ": heartbeat\n\n"
            previous = value
            await asyncio.sleep(2)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.post("/inbound", status_code=204)
async def inbound(request: Request, db: DbSession):
    import base64
    import hmac
    import time
    from uuid import UUID

    from app.models.quote import InboundEvent, Quote

    secret = settings.resend_webhook_secret
    if not secret:
        raise HTTPException(503)
    stamp = request.headers.get("svix-timestamp", "")
    raw = await request.body()
    if not stamp.isdecimal() or len(stamp) > 12 or abs(time.time() - int(stamp)) > 300:
        raise HTTPException(401)
    signed = (
        request.headers.get("svix-id", "").encode() + b"." + stamp.encode() + b"." + raw
    )
    digest = base64.b64encode(
        hmac.digest(base64.b64decode(secret.removeprefix("whsec_")), signed, "sha256")
    ).decode()
    if not any(
        hmac.compare_digest("v1," + digest, v)
        for v in request.headers.get("svix-signature", "").split()
    ):
        raise HTTPException(401)
    event = await request.json()
    if event.get("type") == "email.received":
        from email.utils import parseaddr

        data = event["data"]
        addresses = [parseaddr(a)[1].lower() for a in data.get("to", [])]
        if addresses and db.scalar(
            select(Quote.id).where(Quote.reply_address.in_(addresses)).limit(1)
        ):
            key = str(UUID(data["email_id"]))
            stmt = insert(InboundEvent).values(id=key)
            db.execute(stmt.on_duplicate_key_update(id=key))
            db.commit()
    return Response(status_code=204)
