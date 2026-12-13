"""Quota mensuel de devis (gate premium `unlimited_quotes`)."""

from datetime import date, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Company, Quote
from app.services.features import QuoteQuota, monthly_quote_limit


# Devis créés par l'entreprise depuis le début du mois calendaire courant.
def quotes_created_this_month(db: Session, company_id: int, *, lock: bool = False) -> int:
    month_start = datetime.combine(date.today().replace(day=1), datetime.min.time())
    query = select(func.count()).select_from(Quote).where(
        Quote.company_id == company_id, Quote.created_at >= month_start
    )
    return db.scalar(query.with_for_update() if lock else query) or 0


def quota_for_creation(db: Session, company_id: int) -> QuoteQuota:
    """Sérialise le dernier devis disponible avec l'attribution de sa référence."""
    plan = db.scalar(select(Company.plan).where(Company.id == company_id).with_for_update())
    if plan is None:
        return QuoteQuota(used=0, limit=0)
    limit = monthly_quote_limit(plan)
    used = quotes_created_this_month(db, company_id, lock=True) if limit is not None else 0
    return QuoteQuota(used=used, limit=limit)


def quote_quota(db: Session, company_id: int, plan: str) -> QuoteQuota:
    limit = monthly_quote_limit(plan)
    used = quotes_created_this_month(db, company_id)
    return QuoteQuota(used=used, limit=limit)
