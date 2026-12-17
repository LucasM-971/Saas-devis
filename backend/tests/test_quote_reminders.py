from datetime import timedelta
from unittest.mock import Mock

import pytest
from pydantic import ValidationError

from app.models import Quote
from app.schemas.company import CompanyUpdateIn
from app.services import quote_reminders as reminders
from tests.conftest import register
from tests.test_quote_send import FAKE_PDF, _quote_pret

URL = "/api/v1/companies/current"
STEP = {
    "days": 2,
    "subject": "Devis {reference}",
    "message": "Bonjour {client}\n<test> {entreprise} {validite}",
}


@pytest.mark.parametrize(
    "steps",
    [
        [],
        [STEP, STEP],
        [dict(STEP, days=0)],
        [dict(STEP, days=91)],
        [dict(STEP, subject="test\nBcc: spam")],
        [dict(STEP, message="{client.__class__}")],
    ],
)
def test_bad_steps(steps):
    with pytest.raises(ValidationError):
        CompanyUpdateIn(quoteReminderSteps=steps)


def test_schedule(client, db_sessionmaker, monkeypatch):
    headers = register(client)
    monkeypatch.setattr("app.api.v1.quotes.render_quote_pdf", lambda *a, **kw: FAKE_PDF)
    mail = Mock()
    monkeypatch.setattr(reminders, "send_email", mail)

    def send():
        key = _quote_pret(client, headers)
        assert (
            client.post(f"/api/v1/quotes/{key}/send", headers=headers).status_code
            == 200
        )
        return int(key)

    assert not client.get(URL, headers=headers).json()["quoteReminders"]
    old = send()
    steps = [STEP, dict(STEP, days=5)]
    response = client.patch(
        URL, headers=headers, json={"quoteReminders": True, "quoteReminderSteps": steps}
    )
    assert response.json()["quoteReminderSteps"] == steps
    key = send()
    with db_sessionmaker() as db:
        assert db.get(Quote, old).reminder_to is None
        quote = db.get(Quote, key)
        start = quote.sent_at
        ref = quote.reference

        def run(day):
            return reminders.send_due_quote_reminders(db, start + timedelta(days=day))

        assert not run(1).sent
        assert run(2).sent == [ref]
        assert not run(2).sent
        assert mail.call_count == 1
        args = mail.call_args.kwargs
        assert args["to"] == "alice@example.fr" and args["subject"] == f"Devis {ref}"
        assert "Alice Martin<br>&lt;test&gt;" in args["html"]
        assert not run(4).sent
        mail.side_effect = OSError()
        assert run(5).failed
        assert db.get(Quote, key).reminder_count == 1
        db.rollback()
        for enabled in (False, True):
            assert (
                client.patch(
                    URL, headers=headers, json={"quoteReminders": enabled}
                ).status_code
                == 200
            )
        assert not run(8).sent
        assert db.get(Quote, key).reminder_to is None
        assert mail.call_count == 2


def test_stops_on_decision_or_revocation(client, db_sessionmaker, monkeypatch):
    headers = register(client)
    monkeypatch.setattr("app.api.v1.quotes.render_quote_pdf", lambda *a, **kw: FAKE_PDF)
    mail = Mock()
    monkeypatch.setattr(reminders, "send_email", mail)
    assert (
        client.patch(URL, headers=headers, json={"quoteReminders": True}).status_code
        == 200
    )
    key = _quote_pret(client, headers)
    assert client.post(f"/api/v1/quotes/{key}/send", headers=headers).status_code == 200
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(key))
        company = db.get(reminders.Company, quote.company_id)
        now = quote.sent_at + timedelta(days=3)
        assert reminders.due_step(company, quote, now).days == 3
        assert not reminders.due_step(company, quote, now + timedelta(days=91))
        # Le lien public expire après 30 jours, indépendamment de la validité du devis.
        original_deadline = quote.valid_until
        quote.valid_until = now.date() + timedelta(days=60)
        assert reminders.due_step(company, quote, now + timedelta(days=35))
        quote.valid_until = original_deadline
        for field, value in [
            ("status", "accepted"),
            ("status", "rejected"),
            ("status", "expired"),
            ("email_status", "failed"),
            ("customer_decision_at", now),
            ("customer_email", "autre@example.fr"),
            ("public_token_hash", None),
        ]:
            original = getattr(quote, field)
            setattr(quote, field, value)
            assert not reminders.due_step(company, quote, now)
            setattr(quote, field, original)
        quote.sender_version += 1
        db.commit()
        assert not reminders.send_due_quote_reminders(db, now).sent
        mail.assert_not_called()
