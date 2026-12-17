from datetime import datetime
from uuid import uuid4

from sqlalchemy import select

from app.models import Membership, Quote, User
from app.models.document_grant import DocumentGrant
from app.models.quote import QuoteReply
from app.services.reply_notifications import mark_read, notifications
from tests.conftest import register
from tests.test_quote_send import _quote_pret

URL = "/api/v1/quotes/reply-notifications"


def add_message(db, quote_id, kind="client"):
    row = QuoteReply(
        quote_id=quote_id,
        kind=kind,
        provider_id=str(uuid4()),
        sender="alice@example.fr",
        subject="Chantier",
        body="Une question\nsur le devis",
        received_at=datetime.now(),
    )
    db.add(row)
    db.flush()
    return row.id


def test_private_inbox(client, db_sessionmaker):
    headers = register(client)
    qid = int(_quote_pret(client, headers))
    path = f"/api/v1/quotes/{qid}/replies/read"

    def read(key):
        return client.post(
            path, headers=headers, json={"lastReplyId": str(key)}
        ).status_code

    def inbox():
        return client.get(URL, headers=headers).json()

    assert inbox() == {"items": [], "unreadCount": 0}
    with db_sessionmaker() as db:
        company = db.get(Quote, qid).company_id
        first = add_message(db, qid)
        outgoing = add_message(db, qid, "reply")
        second = add_message(db, qid)
        other = User(email="employee@example.fr", password_hash="dummy")
        db.add(other)
        db.flush()
        member = Membership(company_id=company, user_id=other.id, role="member")
        db.add(member)
        db.commit()
        assert notifications(db, member)["items"] == []
        db.add(
            DocumentGrant(
                membership_id=member.id,
                company_id=company,
                kind="quote",
                document_id=qid,
            )
        )
        db.commit()
        assert notifications(db, member)["unreadCount"] == 2
        mark_read(db, member, qid, second)
        assert notifications(db, member)["unreadCount"] == 0
        member.role = "viewer"
        db.flush()
        assert notifications(db, member)["items"] == []
    data = inbox()
    assert data["unreadCount"] == 2
    assert len(data["items"]) == 1
    row = data["items"][0]
    assert row["unreadCount"] == 2 and row["lastReplyId"] == str(second)
    assert row["quoteId"] == str(qid) and row["clientEmail"] == "alice@example.fr"
    assert row["preview"] == "Une question sur le devis"
    assert read(outgoing) == 404
    assert read(first) == 204
    assert inbox()["unreadCount"] == 1
    assert read(second) == 204
    assert read(first) == 204
    assert inbox()["unreadCount"] == 0
    assert inbox()["items"][0]["unreadCount"] == 0
    with db_sessionmaker() as db:
        add_message(db, qid)
        db.commit()
    assert read(second) == 204
    assert inbox()["unreadCount"] == 1
    outsider = register(client, email="bob@another.fr", company_name="Autre")
    assert client.get(URL, headers=outsider).json()["items"] == []
    assert (
        client.post(
            path, headers=outsider, json={"lastReplyId": str(second)}
        ).status_code
        == 404
    )


def test_count_beyond_dropdown_limit(client, db_sessionmaker):
    headers = register(client)
    with db_sessionmaker() as db:
        owner = db.scalar(select(Membership))
        for i in range(32):
            quote = Quote(company_id=owner.company_id, reference=f"D{i}", status="sent")
            db.add(quote)
            db.flush()
            add_message(db, quote.id)
        db.commit()
    data = client.get(URL, headers=headers).json()
    assert len(data["items"]) == 30 and data["unreadCount"] == 32
