"""Métriques du pilote : conversations complétées, devis envoyés sans retouche, délai.

Usage (depuis backend/) : python -m scripts.pilot_metrics [--days 14] [--company slug]
"""

import argparse
import csv
import math
import statistics
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select

from app.database import SessionLocal
from app.models import Company, Conversation, Quote

ABANDON_HOURS = 24


def _utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _pct(part: int, whole: int) -> str:
    return f"{100 * part / whole:.0f} %" if whole else "n/a (aucune donnée)"


def _minutes(seconds: float) -> str:
    return f"{seconds / 60:.1f} min"


def read_reviews(path: Path, references: set[str]) -> dict[str, str]:
    reviews = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        if not {"reference", "avis"}.issubset(reader.fieldnames or []):
            raise SystemExit("Colonnes attendues : reference;avis")
        for row in reader:
            ref = (row["reference"] or "").strip()
            vote = (row["avis"] or "").strip().upper()
            if ref not in references or ref in reviews or vote not in {"OK", "KO"}:
                raise SystemExit(f"Ligne {reader.line_num} : référence hors période, doublon ou avis invalide")
            reviews[ref] = vote
    return reviews


def run(days: int, company_slug: str | None, avis: Path | None = None) -> None:
    if days <= 0:
        raise SystemExit("La période doit être positive")
    if avis and not company_slug:
        raise SystemExit("--avis nécessite --company pour identifier les devis")
    db = SessionLocal()
    try:
        now = _utcnow()
        since = now - timedelta(days=days)

        company_id: int | None = None
        if company_slug:
            company = db.scalar(select(Company).where(Company.slug == company_slug))
            if company is None:
                raise SystemExit(f"Entreprise inconnue : {company_slug}")
            company_id = company.id

        conv_query = select(Conversation).where(Conversation.created_at >= since)
        quote_query = select(Quote).where(
            Quote.created_at >= since, Quote.conversation_id.is_not(None)
        )
        if company_id is not None:
            conv_query = conv_query.where(Conversation.company_id == company_id)
            quote_query = quote_query.where(Quote.company_id == company_id)

        conversations = db.scalars(conv_query).all()
        conv_by_id = {c.id: c for c in conversations}

        # Une seule cohorte pour les trois indicateurs.
        chat_quotes = [q for q in db.scalars(quote_query) if q.conversation_id in conv_by_id]
        reviews = read_reviews(avis, {q.reference for q in chat_quotes}) if avis else {}

        # ── 1. Taux de complétion ────────────────────────────────────────────
        completed = [c for c in conversations if c.status == "completed"]
        cutoff = now - timedelta(hours=ABANDON_HOURS)
        abandoned = [
            c
            for c in conversations
            if c.status == "abandoned" or (c.status == "open" and (c.last_activity_at or c.created_at) < cutoff)
        ]
        in_progress = [
            c
            for c in conversations
            if c.status == "open" and (c.last_activity_at or c.created_at) >= cutoff
        ]
        settled = len(completed) + len(abandoned)

        # ── 2. Envoyables sans retouche ──────────────────────────────────────
        sent = [q for q in chat_quotes if q.sent_at is not None]
        sent_untouched = [q for q in sent if not q.artisan_edited]
        drafts = [q for q in chat_quotes if q.status == "draft"]
        drafts_touched = [q for q in drafts if q.artisan_edited]

        # ── 3. Délai demande → brouillon ─────────────────────────────────────
        delays: list[float] = []
        for quote in chat_quotes:
            conversation = conv_by_id.get(quote.conversation_id)
            if conversation and quote.created_at and conversation.created_at:
                delta = (quote.created_at - conversation.created_at).total_seconds()
                if delta >= 0:
                    delays.append(delta)

        print(f"MÉTRIQUES PILOTE — {days} derniers jours"
              + (f" — {company_slug}" if company_slug else " — toutes entreprises"))
        print("─" * 64)
        print(f"1. Conversations complétées : {_pct(len(completed), settled)}"
              f"   (seuil ≥ 30 %)")
        print(f"   complétées {len(completed)} · abandonnées {len(abandoned)}"
              f" · en cours {len(in_progress)} (hors calcul)")
        ok = sum(vote == "OK" for vote in reviews.values())
        print(f"2. Envoyables selon l’artisan : {_pct(ok, len(reviews))} (seuil ≥ 50 %)"
              f" · {len(reviews)}/{len(chat_quotes)} avis recueillis")
        print(f"   Envoyés sans retouche : {_pct(len(sent_untouched), len(sent))}")
        print(f"   envoyés {len(sent)} dont sans retouche {len(sent_untouched)}"
              f" · brouillons en attente {len(drafts)} (dont retouchés {len(drafts_touched)})")
        if delays:
            print(f"3. Délai demande → brouillon : médiane {_minutes(statistics.median(delays))}"
                  f" · p90 {_minutes(sorted(delays)[math.ceil(len(delays) * 0.9) - 1])}"
                  f"   (seuil < 5 min)")
        else:
            print("3. Délai demande → brouillon : n/a (aucun devis issu du chat)")
        print("─" * 64)
        print("Rappel : « abandonnée » = open + inactif > 24 h, dérivé à la lecture.")
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=14, help="fenêtre en jours (défaut 14)")
    parser.add_argument("--company", type=str, default=None, help="slug d'entreprise (défaut : toutes)")
    parser.add_argument("--avis", type=Path, help="CSV par entreprise, colonnes reference;avis")
    args = parser.parse_args()
    run(args.days, args.company, args.avis)
