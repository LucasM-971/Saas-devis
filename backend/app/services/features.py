"""Feature flags par offre. Le serveur revérifie chaque gate."""

from dataclasses import dataclass

# Offre attribuée par défaut (inscription, plan inconnu).
DEFAULT_PLAN = "gratuit"

# Nombre d'espaces entreprise possédés (rôle owner) sans l'option multi_company.
FREE_MAX_OWNED_COMPANIES = 1

# Devis créables par mois calendaire ; None = illimité.
_QUOTE_LIMITS: dict[str, int | None] = {
    "gratuit": 30,
    "essentiel": 500,
    "pro": None,
    "entreprise": None,
}

# Utilisateurs (membres + invitations en attente) par espace entreprise.
_SEAT_LIMITS: dict[str, int] = {
    "gratuit": 1,
    "essentiel": 1,
    "pro": 3,
    "entreprise": 10,
}

# Zones d'intervention actives (codes postaux, rayons, villes/départements) ; None = illimité.
_ZONE_LIMITS: dict[str, int | None] = {
    "gratuit": 1,
    "essentiel": 3,
    "pro": None,
    "entreprise": None,
}

# Prix HT en euros : mensuel sans engagement, et équivalent mensuel en annuel
# (annuel = 10 mois facturés, soit 2 mois offerts : 290 / 590 / 1 190 € par an).
PLAN_PRICES: dict[str, dict[str, int]] = {
    "gratuit": {"monthly": 0, "yearly": 0},
    "essentiel": {"monthly": 29, "yearly": 24},
    "pro": {"monthly": 59, "yearly": 49},
    "entreprise": {"monthly": 119, "yearly": 99},
}

# Drapeaux par plan. Chaque clé correspond à une gate serveur ET un verrou UI.
_FEATURES: dict[str, dict[str, bool]] = {
    "gratuit": {
        "quote_customization": False,
        "unlimited_quotes": False,
        "multi_company": False,
        "white_label": False,
    },
    "essentiel": {
        "quote_customization": False,  # modèle de devis (logo, couleurs, mise en page)
        "unlimited_quotes": False,
        "multi_company": False,  # sinon FREE_MAX_OWNED_COMPANIES espace(s)
        "white_label": False,  # retire « Propulsé par Quottra » du widget
    },
    "pro": {
        "quote_customization": True,
        "unlimited_quotes": True,
        "multi_company": False,
        "white_label": True,
    },
    "entreprise": {
        "quote_customization": True,
        "unlimited_quotes": True,
        "multi_company": True,
        "white_label": True,
    },
}


@dataclass(frozen=True)
class QuoteQuota:
    used: int
    limit: int | None  # None = illimité

    @property
    def exhausted(self) -> bool:
        return self.limit is not None and self.used >= self.limit


def plan_features(plan: str) -> dict[str, bool]:
    return dict(_FEATURES.get(plan, _FEATURES[DEFAULT_PLAN]))


def plans_with(feature: str) -> tuple[str, ...]:
    return tuple(plan for plan, flags in _FEATURES.items() if flags.get(feature))


def has_feature(plan: str, feature: str) -> bool:
    return plan_features(plan).get(feature, False)


def monthly_quote_limit(plan: str) -> int | None:
    return _QUOTE_LIMITS.get(plan, _QUOTE_LIMITS[DEFAULT_PLAN])


def seat_limit(plan: str) -> int:
    return _SEAT_LIMITS.get(plan, _SEAT_LIMITS[DEFAULT_PLAN])


def zone_limit(plan: str) -> int | None:
    return _ZONE_LIMITS.get(plan, _ZONE_LIMITS[DEFAULT_PLAN])
