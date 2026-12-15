"""Relances automatiques des factures en retard."""

import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest

import app.services.invoice_reminders as reminders
from app.models import Company, Invoice, Quote, User, Membership
from app.services.invoice_reminders import send_due_reminders

TODAY = date(2026, 12, 11)


@pytest.fixture
def sent(monkeypatch):
    calls: list[dict] = []
    monkeypatch.setattr(
        reminders, "send_invoice_email",
        lambda inv, **kw: calls.append({"ref": inv.reference, **kw}),
    )
    return calls


def _setup(db, *, enabled=True, due_days_ago=4, email="client@example.fr", status="issued"):
    company = Company(name="Acme", public_id=str(uuid.uuid4()), slug=f"acme-{uuid.uuid4().hex[:8]}",
                      invoice_reminders=enabled,
                      contact_email="acme@example.fr")
    db.add(company)
    db.flush()
    quote = Quote(company_id=company.id, reference="DEV-2026-0001", customer_email=email,
                  subtotal=Decimal(1000), total=Decimal(1200), tax_rate=Decimal(20),
                  discount_value=Decimal(0), status="accepted")
    db.add(quote)
    db.flush()
    user = User(email="sender@example.fr", password_hash="dummy", email_verified_at=datetime.now())
    db.add(user)
    db.flush()
    db.add(Membership(user_id=user.id, company_id=company.id, role="owner"))
    invoice = Invoice(sender_id=user.id, sender_version=user.recovery_version,
                      sent_at=datetime.now(), sent_to=email, company_id=company.id, quote_id=quote.id, reference="FAC-2026-0001",
                      kind="final", status=status, amount=Decimal(1200),
                      issued_on=TODAY - timedelta(days=30),
                      due_on=TODAY - timedelta(days=due_days_ago),
                      document_pdf=b"%PDF", document_snapshot={
                          "company_name": "Acme", "client_email": email, "reply_to": company.contact_email,
                          "payment_lines": [], "payment_link": None,
                      })
    db.add(invoice)
    db.commit()
    return invoice.id


def test_relance_puis_idempotent(db_sessionmaker, sent):
    with db_sessionmaker() as db:
        invoice_id = _setup(db)
        report = send_due_reminders(db, today=TODAY)
        assert report.sent == ["FAC-2026-0001"]
        assert sent[0]["reminder"] is True and sent[0]["to"] == "client@example.fr"
        assert sent[0]["reply_to"] == "acme@example.fr"
        assert db.get(Invoice, invoice_id).reminder_count == 1

        # Même jour : rien de plus.
        assert send_due_reminders(db, today=TODAY).sent == []
        assert len(sent) == 1


def test_calendrier_j3_j10_j20_puis_stop(db_sessionmaker, sent):
    with db_sessionmaker() as db:
        invoice_id = _setup(db, due_days_ago=0)
        due = TODAY
        for day, expected in [(2, 0), (3, 1), (9, 1), (10, 2), (19, 2), (20, 3), (40, 3)]:
            # Simule l'écart réel entre relances (garde-fou de 5 jours).
            inv = db.get(Invoice, invoice_id)
            if inv.last_reminder_at:
                inv.last_reminder_at = datetime(2000, 1, 1)
                db.commit()
            send_due_reminders(db, today=due + timedelta(days=day))
            assert db.get(Invoice, invoice_id).reminder_count == expected, day


@pytest.mark.parametrize(
    "kwargs",
    [
        {"enabled": False},  # option désactivée
        {"due_days_ago": 2},  # trop tôt
        {"email": None},  # pas de destinataire
        {"status": "paid"},
        {"status": "cancelled"},
    ],
)
def test_pas_de_relance(db_sessionmaker, sent, kwargs):
    with db_sessionmaker() as db:
        _setup(db, **kwargs)
        assert send_due_reminders(db, today=TODAY).sent == []
    assert sent == []


def test_plafond_quotidien(db_sessionmaker, sent, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "daily_quote_emails_per_company", 0)
    with db_sessionmaker() as db:
        _setup(db)
        report = send_due_reminders(db, today=TODAY)
    assert report.sent == [] and len(report.skipped_cap) == 1


def test_echec_d_envoi_ne_compte_pas(db_sessionmaker, monkeypatch):
    def boom(*a, **kw):
        raise OSError("smtp down")

    monkeypatch.setattr(reminders, "send_invoice_email", boom)
    with db_sessionmaker() as db:
        invoice_id = _setup(db)
        report = send_due_reminders(db, today=TODAY)
        assert report.failed == ["FAC-2026-0001"]
        assert db.get(Invoice, invoice_id).reminder_count == 0


def test_email_de_relance_rendu(monkeypatch):
    import app.services.invoice_mailer as mailer

    captured = {}
    monkeypatch.setattr(mailer, "send_email", lambda **kw: captured.update(kw))
    inv = Invoice(reference="FAC-2026-0001", kind="final", amount=Decimal(1200),
                  due_on=date(2026, 12, 1), customer_name="Jean", status="issued",
                  document_pdf=b"%PDF", document_snapshot={
                      "company_name": "Acme", "payment_lines": [], "payment_link": None,
                  })
    mailer.send_invoice_email(inv, to="c@example.fr", reminder=True)
    assert captured["subject"].startswith("Rappel : votre facture — Quottra")
    assert "01/12/2026" in captured["html"] and "reste à régler" in captured["html"]


@pytest.mark.parametrize("reason", ["suspended", "viewer", "unverified", "no_delivery"])
def test_refus_relance(db_sessionmaker, sent, reason):
    from sqlalchemy import select
    with db_sessionmaker() as db:
        invoice = db.get(Invoice, _setup(db))
        member = db.scalar(select(Membership).where(Membership.user_id == invoice.sender_id))
        if reason == "suspended":
            member.status = "suspended"
        elif reason == "viewer":
            member.role = "viewer"
        elif reason == "unverified":
            db.get(User, invoice.sender_id).email_verified_at = None
        else:
            invoice.sent_at = None
        db.commit()
        assert send_due_reminders(db, today=TODAY).sent == []
        assert not sent
