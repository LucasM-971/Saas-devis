"""Relais local Stripe de test. Lancer depuis backend avec python -m scripts.stripe_local."""

import os
import subprocess
from pathlib import Path

from app.config import settings

EVENTS = (
    "customer.subscription.created,customer.subscription.updated,customer.subscription.deleted,"
    "checkout.session.completed,invoice.payment_succeeded,charge.refunded,refund.updated"
)


def main():
    key = settings.stripe_secret_key
    if settings.environment != "dev" or not key.startswith("sk_test_"):
        raise SystemExit("Une clé Stripe de test et l’environnement dev sont requis.")
    env = {**os.environ, "STRIPE_API_KEY": key}
    result = subprocess.run(
        ["stripe", "listen", "--print-secret"],
        env=env,
        capture_output=True,
        check=False,
        timeout=20,
    )
    secret = result.stdout.decode().strip()
    if (
        result.returncode
        or not secret.startswith("whsec_")
        or not secret.isascii()
        or not secret[6:].isalnum()
    ):
        raise SystemExit("Impossible de vérifier le secret du relais Stripe.")
    if secret not in (settings.local_stripe_cli_secret, settings.stripe_webhook_secret):
        if settings.local_stripe_cli_secret:
            raise SystemExit(
                "Secret local modifié. Vérifier LOCAL_STRIPE_CLI_SECRET dans backend/.env."
            )
        with Path(".env").open("a") as local:
            local.write(f"\nLOCAL_STRIPE_CLI_SECRET={secret}\n")
        subprocess.run(
            ["docker", "compose", "up", "-d", "--wait", "--no-deps", "backend"],
            check=True,
        )
    os.execvpe(
        "stripe",
        [
            "stripe",
            "listen",
            "--events",
            EVENTS,
            "--forward-to",
            "http://127.0.0.1:8000/api/v1/billing/webhook",
        ],
        env,
    )


if __name__ == "__main__":
    main()
