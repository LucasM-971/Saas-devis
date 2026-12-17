from datetime import timedelta
from unittest.mock import Mock
from uuid import uuid4

from app.models import Quote
from app.models.quote import QuoteInbox
from app.services import quote_links, quote_replies
from app.services.quote_reminders import send_due_quote_reminders
from tests.conftest import register
from tests.test_quote_send import FAKE_PDF, _quote_pret


def test_thread(client, db_sessionmaker, monkeypatch):
    headers = register(client)
    monkeypatch.setattr("app.api.v1.quotes.render_quote_pdf", lambda *a, **kw: FAKE_PDF)
    outgoing = Mock()
    monkeypatch.setattr("app.services.quote_thread.send_email", outgoing)
    monkeypatch.setattr("app.services.quote_mailer.send_email", outgoing)
    monkeypatch.setattr("app.services.quote_reminders.send_email", outgoing)
    with db_sessionmaker() as db:
        db.add(QuoteInbox(id=1, domain="example.org", checked_at=quote_links.utc_now()))
        db.commit()
    assert (
        client.patch(
            "/api/v1/companies/current", headers=headers, json={"quoteReminders": True}
        ).status_code
        == 200
    )
    key = _quote_pret(client, headers)
    path = f"/api/v1/quotes/{key}"
    payload = {
        "requestId": str(uuid4()),
        "subject": "Re: Travaux",
        "body": "Bonjour\n<lundi> & mardi",
    }

    def post(**changes):
        return client.post(
            path + "/replies", headers=headers, json={**payload, **changes}
        )

    def history():
        return client.get(path + "/replies", headers=headers).json()

    assert post().status_code == 409
    assert client.post(path + "/send", headers=headers).status_code == 200
    alias = outgoing.call_args.kwargs["reply_to"]
    assert alias.startswith("devis-")
    assert history()[0]["kind"] == "quote"
    assert "Bonjour Alice" in history()[0]["body"]
    assert "/d#" not in history()[0]["body"]
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(key))
        quote.sent_at -= timedelta(days=4)
        db.commit()
        assert send_due_quote_reminders(db).sent
        assert history()[0]["kind"] == "reminder"
        assert outgoing.call_args.kwargs["reply_to"] == alias
        with db.begin():
            assert quote_replies.store_reply(
                db,
                alias,
                {
                    "id": str(uuid4()),
                    "message_id": "<abc@example.fr>",
                    "created_at": quote_links.utc_now().isoformat() + "Z",
                    "from": "alice@example.fr",
                    "to": [alias],
                    "subject": "Travaux",
                    "text": "Quelle date ?",
                    "authentication": {"dmarc": "pass"},
                },
            )
    outgoing.reset_mock()
    assert post(to="elsewhere@example.org").status_code == 422
    assert post(subject="a\nCc: test").status_code == 422
    assert post(body="  ").status_code == 422
    outgoing.assert_not_called()
    outgoing.side_effect = OSError()
    assert post().status_code == 502
    assert len(history()) == 3
    outgoing.side_effect = None
    sent = post()
    assert sent.status_code == 200
    assert post().json() == sent.json()
    assert post(body="différent").status_code == 409
    assert outgoing.call_count == 2
    mail = outgoing.call_args.kwargs
    assert (
        mail["to"] == "alice@example.fr" and mail["in_reply_to"] == "<abc@example.fr>"
    )
    assert mail["reply_to"] == alias and "&lt;lundi&gt; &amp; mardi" in mail["html"]
    assert [r["kind"] for r in history()] == ["reply", "client", "reminder", "quote"]
    assert history()[0]["body"] == payload["body"]
    assert (
        client.get("/api/v1/quotes", headers=headers).json()[0]["emailReplyCount"] == 1
    )
    other = register(client, email="bob@other.fr", company_name="Autre")
    assert (
        client.post(path + "/replies", headers=other, json=payload).status_code == 404
    )
    assert outgoing.call_count == 2
