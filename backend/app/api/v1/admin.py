"""Console d'administration de la plateforme, réservée aux comptes provisionnés.

Pour tout autre compte, la route répond 404 : son existence ne fuit pas.
"""

import re
import time
from collections import Counter
from datetime import UTC, datetime, timedelta
from datetime import date as CalendarDate
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DbSession, is_demo_account
from app.config import settings
from app.models import (
    AuditLog,
    Company,
    Conversation,
    Invitation,
    Invoice,
    InvoicePayment,
    Lead,
    Membership,
    PlatformEntry,
    PriceItem,
    Question,
    Quote,
    QuoteLine,
    QuoteTemplate,
    QuoteVersion,
    RecurringInvoice,
    Service,
    ServiceZone,
    User,
    WidgetSettings,
)
from app.services.ai_limits import report as ai_report
from app.services.features import PLAN_PRICES

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])

TRIAL_WARNING_DAYS = 3
INACTIVE_DAYS = 14
NEW_SIGNUP_HOURS = 24
FAILED_PAYMENT_STATUSES = frozenset({"past_due", "unpaid", "incomplete", "incomplete_expired", "canceled"})


def is_superadmin(user: User, request: Request) -> bool:
    if (settings.environment == "dev" and settings.local_dev_admin_id > 0
            and user.id == settings.local_dev_admin_id and user.email == "lucas@atelier-dupont.fr"
            and user.email_verified_at is not None and not is_demo_account(user)
            and request.url.hostname in {"localhost", "127.0.0.1", "::1", "dashboard.saas-devis.orb.local"}
            and getattr(request.state, "session_id", None)):
        return True
    allowed_ids = {value.strip() for value in settings.superadmin_user_ids.split(",")}
    return (
        str(user.id) in allowed_ids
        and user.email_verified_at is not None
        and user.two_factor_enabled
        and getattr(request.state, "two_factor_verified", False)
        and time.time() - getattr(request.state, "authenticated_at", 0) < settings.privileged_session_minutes * 60
        and not is_demo_account(user)
    )


def require_superadmin(user: CurrentUser, request: Request) -> User:
    if not is_superadmin(user, request):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    return user


Superadmin = Annotated[User, Depends(require_superadmin)]


# Entités métier consultables. Les secrets, jetons et données bancaires restent hors console.
DATASETS = {
    "companies": Company,
    "users": User,
    "memberships": Membership,
    "invitations": Invitation,
    "quotes": Quote,
    "quote_lines": QuoteLine,
    "quote_versions": QuoteVersion,
    "quote_templates": QuoteTemplate,
    "questions": Question,
    "invoices": Invoice,
    "invoice_payments": InvoicePayment,
    "recurring_invoices": RecurringInvoice,
    "leads": Lead,
    "conversations": Conversation,
    "services": Service,
    "price_items": PriceItem,
    "service_zones": ServiceZone,
    "widget_settings": WidgetSettings,
    "audit_logs": AuditLog,
}
HIDDEN_FIELDS = {
    "public_token", "public_token_hash", "public_decision_hash", "payment_token",
    "checkout_key", "checkout_session_id", "document_pdf", "document_snapshot", "sent_pdf", "accepted_pdf",
    "password_hash", "token_hash", "iban", "bic", "stripe_payment_intent",
    "stripe_customer_id", "stripe_subscription_id", "stripe_connect_account_id",
    "session_uid", "ip_address", "flow_state", "notification_prefs",
}


@router.get("/data")
def browse_data(
    db: DbSession,
    _: Superadmin,
    dataset: str = Query(default="companies"),
    company_id: int | None = Query(default=None, ge=1),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> dict:
    model = DATASETS.get(dataset)
    if model is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not Found")
    stmt = select(model)
    count_stmt = select(func.count()).select_from(model)
    if company_id is not None:
        if hasattr(model, "company_id"):
            condition = model.company_id == company_id
        elif model is Company:
            condition = Company.id == company_id
        elif model is User:
            condition = User.id.in_(select(Membership.user_id).where(Membership.company_id == company_id))
        elif model in (QuoteLine, QuoteVersion):
            condition = model.quote_id.in_(select(Quote.id).where(Quote.company_id == company_id))
        else:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Filtre entreprise indisponible")
        stmt = stmt.where(condition)
        count_stmt = count_stmt.where(condition)
    columns = [attr.key for attr in model.__mapper__.column_attrs if attr.key not in HIDDEN_FIELDS]
    rows = db.scalars(stmt.order_by(model.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    return {
        "dataset": dataset,
        "columns": columns,
        "total": db.scalar(count_stmt) or 0,
        "page": page,
        "pageSize": page_size,
        "items": [jsonable_encoder({key: getattr(row, key) for key in columns}) for row in rows],
    }


class AdminCompany(BaseModel):
    id: int
    name: str
    ownerEmail: str | None
    metier: str | None
    department: str | None
    city: str | None
    plan: str
    subscriptionStatus: str | None
    state: str  # trial | paying | payment_failed | expired | disabled
    createdAt: datetime
    customerForDays: int
    trialEndsAt: datetime | None
    lastActivityAt: datetime | None
    quotesCount: int
    conversationsCount: int
    onboardingComplete: bool


class AdminAlert(BaseModel):
    kind: str  # trial_ending | trial_expired | payment_failed | inactive | new_signup
    severity: str  # critical | warning | info
    companyId: int
    companyName: str
    message: str


class AdminOverview(BaseModel):
    generatedAt: datetime
    totals: dict[str, int]
    estimatedMrr: int
    byPlan: dict[str, int]
    byDepartment: dict[str, int]
    byMetier: dict[str, int]
    companies: list[AdminCompany]
    alerts: list[AdminAlert]


_POSTAL = re.compile(r"\b(\d{5})\b\s*([A-Za-zÀ-ÿ' -]+)?")


def parse_location(address: str | None) -> tuple[str | None, str | None]:
    """Département et ville déduits du code postal de l'adresse libre."""
    if not address:
        return None, None
    m = _POSTAL.search(address)
    if not m:
        return None, None
    cp = m.group(1)
    dept = cp[:3] if cp.startswith("97") else cp[:2]
    city = (m.group(2) or "").strip(" ,-") or None
    return dept, city


def _now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def _per_company(db, model: type, agg) -> dict[int, object]:
    rows = db.execute(select(model.company_id, agg).group_by(model.company_id)).all()
    return {cid: v for cid, v in rows}


def _state(c: Company, now: datetime) -> str:
    if not c.is_active:
        return "disabled"
    if c.subscription_status == "active":
        return "paying"
    if c.subscription_status in FAILED_PAYMENT_STATUSES:
        return "payment_failed"
    if c.subscription_status == "trialing" or (c.trial_ends_at and c.trial_ends_at > now):
        return "trial"
    return "expired"


@router.get("/overview", response_model=AdminOverview)
def overview(db: DbSession, _: Superadmin) -> AdminOverview:
    now = _now()
    companies = db.scalars(select(Company).order_by(Company.created_at.desc())).all()

    quotes_count = _per_company(db, Quote, func.count())
    convs_count = _per_company(db, Conversation, func.count())
    last_quote = _per_company(db, Quote, func.max(Quote.updated_at))
    last_conv = _per_company(db, Conversation, func.max(Conversation.created_at))
    has_catalog = _per_company(db, PriceItem, func.count())
    has_zones = _per_company(db, ServiceZone, func.count())
    owners = dict(
        db.execute(
            select(Membership.company_id, User.email)
            .join(User, User.id == Membership.user_id)
            .where(Membership.role == "owner")
            .order_by(Membership.id.desc())
        ).all()
    )

    rows: list[AdminCompany] = []
    alerts: list[AdminAlert] = []
    for c in companies:
        dept, city = parse_location(c.address)
        activity = [d for d in (last_quote.get(c.id), last_conv.get(c.id)) if d]
        last_activity = max(activity) if activity else None
        state = _state(c, now)
        onboarding = bool(c.metier and has_catalog.get(c.id) and has_zones.get(c.id))
        rows.append(
            AdminCompany(
                id=c.id,
                name=c.name,
                ownerEmail=owners.get(c.id),
                metier=c.metier,
                department=dept,
                city=city,
                plan=c.plan,
                subscriptionStatus=c.subscription_status,
                state=state,
                createdAt=c.created_at,
                customerForDays=(now - c.created_at).days,
                trialEndsAt=c.trial_ends_at if state == "trial" else None,
                lastActivityAt=last_activity,
                quotesCount=int(quotes_count.get(c.id, 0)),
                conversationsCount=int(convs_count.get(c.id, 0)),
                onboardingComplete=onboarding,
            )
        )

        def alert(kind: str, severity: str, message: str, c: Company = c) -> None:
            alerts.append(
                AdminAlert(kind=kind, severity=severity, companyId=c.id, companyName=c.name, message=message)
            )

        if state == "payment_failed":
            alert("payment_failed", "critical", f"Paiement en échec (statut Stripe : {c.subscription_status})")
        if state == "trial" and c.trial_ends_at and c.trial_ends_at - now <= timedelta(days=TRIAL_WARNING_DAYS):
            days = max(0, (c.trial_ends_at - now).days)
            alert("trial_ending", "warning", f"Essai terminé dans {days} j, pas encore abonné")
        if state == "expired" and c.trial_ends_at and now - c.trial_ends_at <= timedelta(days=30):
            alert("trial_expired", "warning", "Essai expiré sans abonnement")
        if state in ("paying", "trial"):
            ref = last_activity or c.created_at
            if now - ref > timedelta(days=INACTIVE_DAYS):
                alert("inactive", "warning", f"Aucune activité depuis {(now - ref).days} j")
        if now - c.created_at <= timedelta(hours=NEW_SIGNUP_HOURS):
            detail = "onboarding terminé" if onboarding else "onboarding pas terminé"
            alert("new_signup", "info", f"Nouvelle inscription ({detail})")

    for row in ai_report(db)["companies"]:
        for item in row["alerts"]:
            alerts.append(AdminAlert(companyId=row["id"],companyName=row["name"],**item))

    severity_rank = {"critical": 0, "warning": 1, "info": 2}
    alerts.sort(key=lambda a: severity_rank[a.severity])

    states = Counter(r.state for r in rows)
    paying = [r for r in rows if r.state in ("paying", "payment_failed")]
    return AdminOverview(
        generatedAt=now,
        totals={
            "companies": len(rows),
            "active": states["paying"] + states["trial"],
            "paying": states["paying"],
            "trial": states["trial"],
            "paymentFailed": states["payment_failed"],
            "expired": states["expired"],
            "disabled": states["disabled"],
            "users": db.scalar(select(func.count()).select_from(User)) or 0,
            "newLast7Days": sum(1 for r in rows if now - r.createdAt <= timedelta(days=7)),
        },
        estimatedMrr=sum(PLAN_PRICES.get(r.plan, {}).get("monthly", 0) for r in paying if r.state == "paying"),
        byPlan=dict(Counter(r.plan for r in paying)),
        byDepartment=dict(Counter(r.department or "?" for r in rows).most_common()),
        byMetier=dict(Counter(r.metier or "?" for r in rows).most_common()),
        companies=rows,
        alerts=alerts,
    )


class EntryInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    date: CalendarDate = Field(ge=CalendarDate(2000, 1, 1), le=CalendarDate(2100, 12, 31))
    kind: Literal["income", "expense"]
    category: str = Field(min_length=1, max_length=60)
    label: str = Field(min_length=1, max_length=160)
    reference: str = Field(default="", max_length=100)
    companyId: int | None = Field(default=None, gt=0)
    amountCents: int = Field(strict=True, gt=0, le=999_999_999_999)
    vatCents: int = Field(strict=True, ge=0)

    @model_validator(mode="after")
    def check_vat(self):
        if self.vatCents > self.amountCents:
            raise ValueError("La TVA dépasse le montant TTC")
        return self


@router.post("/entries", status_code=201)
def record_entry(payload: EntryInput, db: DbSession, admin: Superadmin) -> dict:
    if payload.companyId and not db.get(Company, payload.companyId):
        raise HTTPException(404, "Entreprise introuvable")
    entry = PlatformEntry(
        booked_on=payload.date, company_id=payload.companyId, kind=payload.kind, category=payload.category,
        label=payload.label, reference=payload.reference, amount_cents=payload.amountCents,
        vat_cents=payload.vatCents, created_by=admin.id,
    )
    db.add(entry)
    db.commit()
    return {"id": entry.id}


@router.post("/entries/{entry_id}/cancel", status_code=204)
def cancel_entry(entry_id: int, db: DbSession, admin: Superadmin) -> None:
    entry = db.get(PlatformEntry, entry_id, with_for_update=True)
    if entry is None:
        raise HTTPException(404, "Écriture introuvable")
    if entry.cancelled_at is None:
        entry.cancelled_at = _now()
        entry.cancelled_by = admin.id
        db.commit()


@router.get("/report")
def annual_report(db: DbSession, _: Superadmin, year: int = Query(ge=2000, le=2100)) -> dict:
    start, end = CalendarDate(year, 1, 1), CalendarDate(year + 1, 1, 1)
    metrics = {
        "signups": Company, "quotes": Quote, "conversations": Conversation,
        "leads": Lead, "invoices": Invoice,
    }
    months = [dict(month=i, **dict.fromkeys(metrics, 0)) for i in range(1, 13)]
    for key, model in metrics.items():
        created = model.created_at
        month = func.month(created)
        counts = select(month, func.count()).where(created >= start, created < end).group_by(month)
        for number, count in db.execute(counts):
            months[number - 1][key] = count

    day = PlatformEntry.booked_on
    entries = db.scalars(select(PlatformEntry).where(day >= start, day < end)
                         .order_by(day.desc(), PlatformEntry.id.desc()))
    return {
        "months": months,
        "entries": [
            {
                "id": row.id, "date": row.booked_on, "kind": row.kind,
                "category": row.category, "label": row.label, "reference": row.reference,
                "amountCents": row.amount_cents, "vatCents": row.vat_cents,
                "companyId": row.company_id, "source": row.source, "receipt": row.receipt,
                "cancelled": row.cancelled_at is not None,
            }
            for row in entries
        ],
    }
