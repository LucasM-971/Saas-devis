from datetime import datetime, timedelta

import pytest

from app.models import Company, Conversation, Quote
from scripts import pilot_metrics as metrics


def test_indicateurs_et_avis(db_sessionmaker, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(metrics, "SessionLocal", db_sessionmaker)
    now = datetime(2026, 12, 21)
    monkeypatch.setattr(metrics, "_utcnow", lambda: now)
    with db_sessionmaker() as db:
        company = Company(public_id="k" * 36, name="Test", slug="pilote")
        db.add(company)
        db.flush()
        for i, minutes in enumerate((1, 7, None)):
            start = now - timedelta(days=2)
            chat = Conversation(company_id=company.id, session_uid=str(i), created_at=start,
                                status="completed" if minutes else "open")
            db.add(chat)
            db.flush()
            if minutes:
                db.add(Quote(company_id=company.id, conversation_id=chat.id, reference=f"D{i}",
                             created_at=start + timedelta(minutes=minutes)))
        db.commit()
    path = tmp_path / "avis.csv"
    path.write_text("reference;avis\nD0;OK\nD1;KO\n")
    metrics.run(14, "pilote", path)
    report = capsys.readouterr().out
    assert "complétées : 67 %" in report
    assert "artisan : 50 %" in report and "2/2 avis" in report
    assert "médiane 4.0 min · p90 7.0 min" in report
    assert "Envoyés sans retouche : n/a" in report


@pytest.mark.parametrize("data", ["D0;OK\nD0;KO", "D1;OK", "D0;peut-être"])
def test_avis_invalides(tmp_path, data):
    path = tmp_path / "avis.csv"
    path.write_text("reference;avis\n" + data)
    with pytest.raises(SystemExit):
        metrics.read_reviews(path, {"D0"})
