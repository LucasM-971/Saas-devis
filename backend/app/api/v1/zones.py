import re

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select

from app.api.deps import ActiveMembership, DbSession
from app.models import Company, ServiceZone
from app.services import audit_service
from app.services.geo import area_label, covered_communes, departement_name, search_areas
from app.services.features import zone_limit
from app.services.permissions import require_admin

router = APIRouter(prefix="/api/v1/zones", tags=["zones"])

# Code postal français : 5 chiffres.
_POSTAL_RE = re.compile(r"^\d{5}$")


class ZoneOut(BaseModel):
    id: str
    postalCode: str
    label: str
    lat: float | None = None
    lng: float | None = None
    radiusKm: float | None = None
    areaType: str | None = None
    areaCode: str | None = None


# Soit un code postal, soit un cercle (lat + lng + radiusKm).
class ZoneIn(BaseModel):
    postalCode: str = Field(default="", max_length=10)
    # Colonne String(100) : au-delà, l'INSERT échouerait en DataError (500).
    label: str | None = Field(default=None, max_length=100)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    radiusKm: float | None = Field(default=None, gt=0, le=500)
    # Ou une zone saisie : commune (INSEE), département, région, pays (« FR »).
    areaType: str | None = Field(default=None, max_length=20)
    areaCode: str | None = Field(default=None, max_length=10)


def _serialize(zones: list[ServiceZone]) -> list[ZoneOut]:
    return [
        ZoneOut(
            id=str(z.id), postalCode=z.postal_code or "", label=z.label,
            lat=z.latitude, lng=z.longitude, radiusKm=z.radius_km,
            areaType=z.area_type, areaCode=z.area_code,
        )
        for z in zones
    ]


# Zone d'intervention de l'entreprise : filtre d'éligibilité du chat.
@router.get("", response_model=list[ZoneOut])
def list_zones(db: DbSession, membership: ActiveMembership) -> list[ZoneOut]:
    zones = db.scalars(
        select(ServiceZone)
        .where(ServiceZone.company_id == membership.company_id, ServiceZone.is_active.is_(True))
        .order_by(ServiceZone.id)
    ).all()
    return _serialize(zones)


# Remplace la zone d'intervention (codes postaux dédupliqués, anciens désactivés).
@router.put("", response_model=list[ZoneOut])
def replace_zones(
    payload: list[ZoneIn], db: DbSession, membership: ActiveMembership
) -> list[ZoneOut]:
    require_admin(membership)
    company_id = membership.company_id

    seen: set[str] = set()
    cleaned: list[tuple[str, str]] = []
    circles: list[ServiceZone] = []
    areas: dict[tuple[str, str], ServiceZone] = {}
    for entry in payload:
        if entry.areaType:
            key = (entry.areaType, (entry.areaCode or "").strip())
            label = area_label(*key)
            if label is None:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Zone inconnue")
            areas.setdefault(key, ServiceZone(
                company_id=company_id, label=label, area_type=key[0], area_code=key[1],
            ))
            continue
        if entry.lat is not None and entry.lng is not None and entry.radiusKm:
            if len(circles) >= 50:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "50 zones maximum")
            circles.append(ServiceZone(
                company_id=company_id,
                label=(entry.label or "").strip()[:100] or f"{entry.radiusKm:g} km",
                latitude=entry.lat, longitude=entry.lng, radius_km=entry.radiusKm,
            ))
            continue
        code = entry.postalCode.strip()
        if not code:
            continue
        if not _POSTAL_RE.match(code):
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                f"Code postal invalide : « {code} » (5 chiffres attendus)",
            )
        if code in seen:
            continue
        seen.add(code)
        cleaned.append((code, (entry.label or "").strip() or code))

    company = db.get(Company, company_id, with_for_update=True)
    limit = zone_limit(company.plan if company else "")
    total = len(cleaned) + len(circles) + len(areas)
    if limit is not None and total > limit:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"Limite de zones atteinte ({limit} sur votre offre) : passez à l'offre Pro",
        )

    existing = db.scalars(
        select(ServiceZone).where(
            ServiceZone.company_id == company_id, ServiceZone.is_active.is_(True)
        ).with_for_update()
    ).all()
    for zone in existing:
        zone.is_active = False

    created = [
        ServiceZone(company_id=company_id, postal_code=code, label=label)
        for code, label in cleaned
    ]
    created += circles + list(areas.values())
    db.add_all(created)
    audit_service.record(
        db, company_id=company_id, type_="pricing",
        action="a mis à jour la zone d'intervention",
        target=f"{len(cleaned)} code(s) postal(aux), {len(circles)} rayon(s), {len(areas)} ville(s)/département(s)/région(s)",
        actor_user_id=membership.user_id,
    )
    db.commit()
    for zone in created:
        db.refresh(zone)
    return _serialize(created)


class CircleIn(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    radiusKm: float = Field(gt=0, le=500)


class DepartementCoverage(BaseModel):
    code: str
    name: str
    communes: int


class CoverageOut(BaseModel):
    communes: int
    departements: list[DepartementCoverage]
    mainCities: list[str]


# Ce que couvrent les cercles : nombre de communes, départements, plus grandes villes.
# Lecture pure (GET) : cercles passés en « lat,lng,rayon;lat,lng,rayon ».
@router.get("/coverage", response_model=CoverageOut)
def coverage(membership: ActiveMembership, circles: str = Query(max_length=2000)) -> CoverageOut:
    try:
        parsed = [
            CircleIn(lat=float(a), lng=float(b), radiusKm=float(r))
            for a, b, r in (part.split(",") for part in circles.split(";") if part)
        ]
    except (ValueError, ValidationError):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Cercles invalides") from None
    if len(parsed) > 50:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "50 zones maximum")
    circles = parsed
    communes = covered_communes((c.lat, c.lng, c.radiusKm) for c in circles)
    per_dep: dict[str, int] = {}
    for c in communes:
        per_dep[c.departement] = per_dep.get(c.departement, 0) + 1
    biggest = sorted(communes, key=lambda c: -c.population)[:8]
    return CoverageOut(
        communes=len(communes),
        departements=[
            DepartementCoverage(code=code, name=departement_name(code), communes=n)
            for code, n in sorted(per_dep.items(), key=lambda kv: -kv[1])
        ],
        mainCities=[c.name for c in biggest],
    )


class AreaSuggestion(BaseModel):
    type: str  # postal | commune | departement | region | pays
    code: str
    label: str


# Saisie manuelle : suggestions de villes, départements, pays ou code postal.
@router.get("/search", response_model=list[AreaSuggestion])
def search(membership: ActiveMembership, q: str = Query(max_length=80)) -> list[AreaSuggestion]:
    return [AreaSuggestion(**s) for s in search_areas(q)]
