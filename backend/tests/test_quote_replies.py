from datetime import timedelta
from unittest.mock import Mock
from uuid import uuid4

import httpx

from app.models import Quote
from app.models.quote import QuoteInbox
from app.services import quote_links, quote_replies
from app.services.quote_reminders import send_due_quote_reminders
from tests.conftest import register
from tests.test_quote_send import FAKE_PDF, _quote_pret


def test_email_response(client, db_sessionmaker, monkeypatch):
    headers = register(client)
    monkeypatch.setattr("app.api.v1.quotes.render_quote_pdf", lambda *a, **kw: FAKE_PDF)
    mail = Mock()
    monkeypatch.setattr("app.api.v1.quotes.send_quote_email", mail)
    monkeypatch.setattr(quote_replies.time, "sleep", lambda _: None)
    domain = "example.org"
    with db_sessionmaker() as db:
        db.add(QuoteInbox(id=1, domain=domain, checked_at=quote_links.utc_now()))
        db.commit()
    url = "/api/v1/companies/current"
    assert client.get(url, headers=headers).json()["quoteReplyTracking"]
    assert (
        client.patch(url, headers=headers, json={"quoteReminders": True}).status_code
        == 200
    )
    key = _quote_pret(client, headers)
    path = f"/api/v1/quotes/{key}"
    assert client.post(path + "/send", headers=headers).status_code == 200
    alias = mail.call_args.kwargs["reply_to"]
    assert alias.startswith("devis-") and alias.endswith("@example.org")
    item = {
        "id": str(uuid4()),
        "to": [alias],
        "from": "Alice <alice@example.fr>",
        "created_at": quote_links.utc_now().isoformat() + "Z",
        "subject": "Re: devis",
        "html": "<p>Merci !</p><script>danger</script>",
        "authentication": {"dmarc": "pass"},
    }

    def handle(request):
        if request.url.path == "/emails/receiving":
            return httpx.Response(200, json={"data": [item], "has_more": False})
        assert request.url.path == "/emails/receiving/" + item["id"]
        return httpx.Response(200, json=item)

    with (
        db_sessionmaker() as db,
        httpx.Client(
            base_url="https://test.local", transport=httpx.MockTransport(handle)
        ) as inbox,
    ):
        for patch in [
            {"from": "other@example.fr"},
            {"headers": {"Auto-Submitted": "auto-replied"}},
            {"authentication": {"dmarc": "fail"}},
            {"to": ["other@example.org"]},
        ]:
            with db.begin():
                assert not quote_replies.store_reply(db, alias, {**item, **patch})
        with db.begin():
            quote = db.get(Quote, int(key))
            assert quote.reminder_to
            db.get(QuoteInbox, 1).checked_at -= timedelta(minutes=10)
        assert not send_due_quote_reminders(db, quote.sent_at + timedelta(days=4)).sent
        assert quote_replies.sync(db, inbox, domain) == 1
        assert quote_replies.sync(db, inbox, domain) == 0
        assert not send_due_quote_reminders(db, quote.sent_at + timedelta(days=4)).sent
        db.refresh(quote)
        assert quote.reminder_to is None
        assert quote.status == "sent"
        assert quote.email_reply_count == 1
        assert (
            client.get("/api/v1/quotes", headers=headers).json()[0]["emailReplyCount"]
            == 1
        )
        replies = client.get(path + "/replies", headers=headers).json()
        assert len(replies) == 1 and replies[0]["body"] == "Merci !"
        assert replies[0]["sender"] == "alice@example.fr"
        second = dict(
            item,
            id=str(uuid4()),
            text="Autre question",
            created_at=(quote_links.utc_now() + timedelta(seconds=5)).isoformat() + "Z",
        )
        with db.begin_nested():
            assert quote_replies.store_reply(db, alias, second)
        db.commit()
        replies = client.get(path + "/replies", headers=headers).json()
        assert len(replies) == 2 and replies[0]["body"] == "Autre question"
        other = register(client, email="bob@other.fr", company_name="Autre")
        assert client.get(path + "/replies", headers=other).status_code == 404
