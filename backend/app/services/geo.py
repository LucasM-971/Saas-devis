"""Zone d'intervention par rayon : quelles communes un cercle (centre + km) couvre-t-il.

Une commune est couverte si son centre est dans au moins un cercle. Un code postal est
desservi si une de ses communes est couverte. Source : geo.api.gouv.fr (communes de France).
"""

import json
import math
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

_DATA = Path(__file__).resolve().parent.parent / "data" / "communes.json"

Circle = tuple[float, float, float]  # (lat, lon, rayon_km)


@dataclass(frozen=True)
class Commune:
    name: str
    departement: str
    lat: float
    lon: float
    postal_codes: tuple[str, ...]
    population: int
    insee: str


@lru_cache(maxsize=1)
def _load() -> tuple[dict[str, str], tuple[Commune, ...]]:
    raw = json.loads(_DATA.read_text(encoding="utf-8"))
    communes = tuple(
        Commune(name, dep, lat, lon, tuple(cps), pop, insee)
        for name, dep, lat, lon, cps, pop, insee in raw["communes"]
    )
    return raw["departements"], communes


def departement_name(code: str) -> str:
    return _load()[0].get(code, code)


@lru_cache(maxsize=1)
def _by_postal() -> dict[str, tuple[Commune, ...]]:
    index: dict[str, list[Commune]] = {}
    for c in _load()[1]:
        for cp in c.postal_codes:
            index.setdefault(cp, []).append(c)
    return {cp: tuple(v) for cp, v in index.items()}


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return " ".join(text.replace("-", " ").replace("'", " ").split())


@lru_cache(maxsize=1)
def _by_name() -> dict[str, tuple[Commune, ...]]:
    index: dict[str, list[Commune]] = {}
    for c in _load()[1]:
        index.setdefault(_norm(c.name), []).append(c)
    return {k: tuple(sorted(v, key=lambda c: -c.population)) for k, v in index.items()}


def distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def _inside(c: Commune, circles: Iterable[Circle]) -> bool:
    return any(distance_km(c.lat, c.lon, lat, lon) <= r for lat, lon, r in circles)


def covered_communes(circles: Iterable[Circle]) -> list[Commune]:
    circles = list(circles)
    if not circles:
        return []
    return [c for c in _load()[1] if _inside(c, circles)]


# Vrai si une des communes du code postal tombe dans un cercle.
def postal_in_circles(postal_code: str | None, circles: Iterable[Circle]) -> bool:
    if not postal_code:
        return False
    circles = list(circles)
    return any(_inside(c, circles) for c in _by_postal().get(postal_code.strip(), ()))


# Code postal d'une ville citée par son nom (« Paris », « st etienne »…) ; None si inconnue.
# Homonymes : la commune la plus peuplée l'emporte, sauf si le département est précisé.
def postal_code_for_city(city: str | None, departement: str | None = None) -> str | None:
    if not city:
        return None
    name = _norm(city)
    if name.startswith(("st ", "ste ")):
        name = name.replace("st ", "saint ", 1).replace("ste ", "sainte ", 1)
    matches = _by_name().get(name, ())
    if departement:
        matches = tuple(c for c in matches if c.departement == departement) or matches
    return matches[0].postal_codes[0] if matches else None


# ─── Zones saisies à la main : commune, département, pays ─────────────────────

AREA_TYPES = ("commune", "departement", "pays")
Area = tuple[str, str]  # (type, code) : ("commune", "75056"), ("departement", "69"), ("pays", "FR")


@lru_cache(maxsize=1)
def _by_insee() -> dict[str, Commune]:
    return {c.insee: c for c in _load()[1]}


def commune_by_insee(insee: str) -> Commune | None:
    return _by_insee().get(insee)


def area_label(kind: str, code: str) -> str | None:
    if kind == "pays":
        return "France entière" if code == "FR" else None
    if kind == "departement":
        name = _load()[0].get(code)
        return f"{name} ({code})" if name else None
    if kind == "commune":
        c = commune_by_insee(code)
        return f"{c.name} ({c.departement})" if c else None
    return None


# Vrai si une des communes du code postal est dans une des zones saisies.
def postal_in_areas(postal_code: str | None, areas: Iterable[Area]) -> bool:
    if not postal_code:
        return False
    communes = _by_postal().get(postal_code.strip(), ())
    if not communes:
        return False
    for kind, code in areas:
        if kind == "pays" and code == "FR":
            return True
        if kind == "departement" and any(c.departement == code for c in communes):
            return True
        if kind == "commune" and any(c.insee == code for c in communes):
            return True
    return False


# Suggestions pour « Lyon », « Rhône », « 69 », « 69003 », « France ».
def search_areas(query: str, limit: int = 8) -> list[dict]:
    q = _norm(query)
    if not q:
        return []
    out: list[dict] = []
    if q.isdigit() and len(q) == 5:
        out.append({"type": "postal", "code": q, "label": f"Code postal {q}"})
        for c in _by_postal().get(q, ())[:3]:
            out.append({"type": "commune", "code": c.insee, "label": f"{c.name} ({c.departement})"})
        return out
    if "france".startswith(q):
        out.append({"type": "pays", "code": "FR", "label": "France entière"})
    deps = _load()[0]
    for code, name in deps.items():
        if q == code.lower() or _norm(name).startswith(q):
            out.append({"type": "departement", "code": code, "label": f"{name} ({code})"})
    if len(q) >= 2:
        hits = [c for c in _load()[1] if _norm(c.name).startswith(q)]
        hits.sort(key=lambda c: (_norm(c.name) != q, -c.population))
        for c in hits[: max(0, limit - len(out))]:
            out.append({"type": "commune", "code": c.insee, "label": f"{c.name} ({c.departement})"})
    return out[:limit]
