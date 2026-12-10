"""Feature flags par offre. Le serveur revérifie chaque gate."""

from dataclasses import dataclass

# Offre attribuée par défaut (inscription, plan inconnu).
DEFAULT_PLAN = "essentiel"

# Nombre d'espaces entreprise possédés (rôle owner) sans l'option multi_company.
FREE_MAX_OWNED_COMPANIES = 1

# Devis créables par mois calendaire ; None = illimité.
_QUOTE_LIMITS: dict[str, int | None] = {
    "essentiel": 40,
    "pro": 200,
    "entreprise": None,
}

# Prix HT en euros : mensuel sans engagement, et équivalent mensuel en annuel.
PLAN_PRICES: dict[str, dict[str, int]] = {
    "essentiel": {"monthly": 29, "yearly": 19},
    "pro": {"monthly": 59, "yearly": 49},
    "entreprise": {"monthly": 129, "yearly": 109},
}

# Drapeaux par plan. Chaque clé correspond à une gate serveur ET un verrou UI.
_FEATURES: dict[str, dict[str, bool]] = {
    "essentiel": {
        "quote_customization": False,  # modèle de devis (logo, couleurs, mise en page)
        "unlimited_quotes": False,
        "multi_company": False,  # sinon FREE_MAX_OWNED_COMPANIES espace(s)
    },
    "pro": {
        "quote_customization": True,
        "unlimited_quotes": False,
        "multi_company": False,
    },
    "entreprise": {
        "quote_customization": True,
        "unlimited_quotes": True,
        "multi_company": True,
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
