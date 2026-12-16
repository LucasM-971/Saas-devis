import json
from fastapi import APIRouter, HTTPException, status

from app.api.deps import ActiveMembership, DbSession
from app.models import Company, QuoteTemplate
from app.schemas.quote_template import QuoteTemplateIn, QuoteTemplateOut
from app.services.features import has_feature
from app.services.permissions import require_admin
from sqlalchemy import select

router = APIRouter(prefix="/api/v1/quote-templates", tags=["quote-templates"])

DEFAULTS = QuoteTemplateIn()


# Modèle appliqué au PDF envoyé au client : seulement si l'offre inclut la personnalisation.
def active_template_config(db, company: Company) -> dict | None:
    if not has_feature(company.plan, "quote_customization"):
        return None
    t = db.scalar(select(QuoteTemplate).where(QuoteTemplate.company_id == company.id))
    if t is None or not t.config:
        return None
    cfg = json.loads(t.config) if isinstance(t.config, str) else t.config
    return cfg if isinstance(cfg, dict) else None


def _serialize(t: QuoteTemplate | None) -> QuoteTemplateOut:
    if t is None:
        return QuoteTemplateOut(
            accentColor=DEFAULTS.accentColor,
            logoDataUrl=None,
            logoPosition=DEFAULTS.logoPosition,
            showReference=DEFAULTS.showReference,
            showDate=DEFAULTS.showDate,
            showClientEmail=DEFAULTS.showClientEmail,
            showCompanyDetails=DEFAULTS.showCompanyDetails,
            showLegal=DEFAULTS.showLegal,
            footerText=DEFAULTS.footerText,
            backgroundImageUrl=None,
        )
    cfg: dict = json.loads(t.config) if t.config else {}
    return QuoteTemplateOut(
        accentColor=cfg.get("accentColor", DEFAULTS.accentColor),
        logoDataUrl=cfg.get("logoDataUrl"),
        logoPosition=cfg.get("logoPosition", DEFAULTS.logoPosition),
        showReference=cfg.get("showReference", DEFAULTS.showReference),
        showDate=cfg.get("showDate", DEFAULTS.showDate),
        showClientEmail=cfg.get("showClientEmail", DEFAULTS.showClientEmail),
        showCompanyDetails=cfg.get("showCompanyDetails", DEFAULTS.showCompanyDetails),
        showLegal=cfg.get("showLegal", DEFAULTS.showLegal),
        footerText=cfg.get("footerText", DEFAULTS.footerText),
        conditionsTitle=cfg.get("conditionsTitle") or "Conditions",
        conditionsText=cfg.get("conditionsText") or "",
        backgroundImageUrl=cfg.get("backgroundImageUrl"),
        canvasLayout=cfg.get("canvasLayout"),
    )


@router.get("", response_model=QuoteTemplateOut)
def get_template(db: DbSession, membership: ActiveMembership) -> QuoteTemplateOut:
    t = db.scalars(
        select(QuoteTemplate).where(QuoteTemplate.company_id == membership.company_id)
    ).first()
    return _serialize(t)


@router.patch("", response_model=QuoteTemplateOut)
def upsert_template(
    payload: QuoteTemplateIn, db: DbSession, membership: ActiveMembership
) -> QuoteTemplateOut:
    require_admin(membership)
    # Personnalisation du modèle incluse dès l'offre Essentiel.
    company = db.get(Company, membership.company_id)
    if company is None or not has_feature(company.plan, "quote_customization"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Fonctionnalité non incluse : passez à l'offre Essentiel pour personnaliser vos devis.",
        )
    t = db.scalars(
        select(QuoteTemplate).where(QuoteTemplate.company_id == membership.company_id)
    ).first()
    cfg = payload.model_dump()
    if t is None:
        t = QuoteTemplate(
            company_id=membership.company_id, name="default", config=json.dumps(cfg)
        )
        db.add(t)
    else:
        t.config = json.dumps(cfg)
    db.commit()
    db.refresh(t)
    return _serialize(t)
