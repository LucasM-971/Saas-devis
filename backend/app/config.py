from typing import Literal
from urllib.parse import urlsplit
from sqlalchemy.engine import make_url
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "mysql+pymysql://devis:devis@localhost:3306/devis_ai"
    secret_key: str = "change-me"
    # Clé Fernet des champs chiffrés en base (IBAN, BIC). Vide : dérivée de SECRET_KEY.
    # Générer : python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    field_encryption_key: str = ""
    assistant_encryption_key: str = ""
    # "dev" ou "prod" ; en prod, les comptes seedés à privilèges ont un mot de passe aléatoire
    environment: Literal["dev", "test", "demo", "prod"] = "dev"
    service_role: Literal["api", "migrations", "relances"] = "api"
    # Taux de refinancement BCE (en %) servant aux pénalités de retard des factures
    # (C. com. L441-10 : taux BCE + 10 points). À mettre à jour chaque semestre.
    ecb_refi_rate: float = 2.15
    access_token_expire_minutes: int = 60
    privileged_session_minutes: int = 30
    # Fournisseur LLM : "anthropic" (défaut), "gemini", "mistral" ou "ollama" (local).
    llm_provider: str = "anthropic"
    anthropic_api_key: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    mistral_api_key: str = ""
    mistral_model: str = "mistral-small-latest"
    # Ollama tourne sur l'hôte : depuis Docker, il est joignable via host.docker.internal.
    ollama_url: str = "http://host.docker.internal:11434"
    ollama_model: str = "qwen2.5:7b"
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_contact: str = "mailto:contact@quottra.fr"
    resend_webhook_secret: str = ""
    frontend_url: str = "http://localhost:5173"
    # Compte de démonstration public (identifiants affichés sur la landing) :
    # lecture seule côté serveur et jamais bloqué par les échecs de connexion.
    demo_account_email: str = "demo@quotra.com"
    # Identifiants internes des comptes provisionnés pour la console plateforme.
    superadmin_user_ids: str = ""
    # Programme bêta : codes valables, séparés par des virgules (vide = désactivé).
    beta_codes: str = ""
    local_dev_admin_id: int = 0
    local_stripe_cli_secret: str = ""
    # Limitation de débit des endpoints publics / auth (désactivable en local).
    rate_limit_enabled: bool = True
    rate_limit_storage: str = "memory"
    # Plafond d'appels IA par entreprise sur 24 h glissantes (chat public, aperçu,
    # import) : borne la facture même si les requêtes viennent de milliers d'IP.
    llm_daily_calls_per_company: int = 1000
    llm_daily_calls_global: int = 5000
    llm_max_concurrent_per_company: int = 2
    llm_max_concurrent_global: int = 8
    # Plafonds d'e-mails par entreprise sur 24 h glissantes (anti-spam, réputation du domaine).
    daily_quote_emails_per_company: int = 100
    daily_invitations_per_company: int = 20
    # Lire X-Forwarded-For uniquement derrière un proxy de confiance
    trust_proxy_headers: bool = False
    # E-mails : "console" (dev, affiche dans les logs) ou "smtp" (production).
    email_mode: str = "console"
    email_from: str = "Quottra <no-reply@quottra.fr>"
    # Destinataire des messages du formulaire de contact du dashboard.
    support_email: str = "support@quottra.fr"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    # L'envoi est synchrone dans la requête : timeout court, erreur nette.
    smtp_timeout_seconds: int = 8
    # Sentry activé si un DSN est fourni
    sentry_dsn: str = ""
    # Paiement en ligne Stripe : sans clé, le changement d'offre reste simulé (dev, tests).
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_simulation_enabled: bool = False
    # Stripe Connect (paiement des factures par carte) : secret du webhook « Connect »
    # et commission de la plateforme en % du montant payé (0 : aucune).
    stripe_connect_webhook_secret: str = ""
    stripe_connect_fee_percent: float = 0.0
    # Calcul de la TVA par Stripe Tax (à activer une fois Stripe Tax configuré).
    stripe_automatic_tax: bool = False

    # Refuse de démarrer en prod avec une clé faible
    @model_validator(mode="after")
    def _check_secret_key(self) -> "Settings":
        if self.environment == "prod":
            database = make_url(self.database_url)
            def placeholder(value):
                return not value or not value.strip() or any(
                    mark in value.lower() for mark in ("changer-moi", "change-me", "changeme", "example", "replace-me")
                )

            if placeholder(database.password) or database.password == "devis":
                raise ValueError("Identifiants SQL de production requis")
            if self.stripe_simulation_enabled:
                raise ValueError("Simulation Stripe interdite en production")
            if self.service_role == "migrations":
                return self
            url = urlsplit(self.frontend_url)
            if url.scheme != "https" or not url.hostname or url.username or url.hostname == "votre-domaine.fr":
                raise ValueError("FRONTEND_URL HTTPS de production requise")
            if not self.rate_limit_enabled:
                raise ValueError("RATE_LIMIT_ENABLED doit rester actif en production.")
            key = self.secret_key
            weak = key.lower() in {"change-me", "changeme", "secret"} or "changer-moi" in key.lower()
            if weak or placeholder(key) or len(key.strip()) < 32:
                raise ValueError(
                    "SECRET_KEY faible ou par défaut en production : définir une clé "
                    "aléatoire d'au moins 32 caractères (python -c \"import secrets; print(secrets.token_urlsafe(48))\")."
                )
            # En console, le contenu complet des e-mails (données clients) part dans les logs.
            if not self.smtp_host.strip() or not self.smtp_user.strip() or placeholder(self.smtp_password):
                raise ValueError("Identifiants SMTP requis")
            if self.email_mode != "smtp":
                raise ValueError("EMAIL_MODE=smtp obligatoire en production (console = données dans les logs).")
        return self


settings = Settings()
