"""Synchronisation dédiée, sans clé de réception dans le serveur HTTP."""

import logging
import os
import re
import time

import httpx

from app.database import SessionLocal
from app.services.quote_replies import consume_events, sync

log = logging.getLogger("devis.reponses")


def main():
    logging.basicConfig(level=logging.INFO)
    key = os.environ.get("RESEND_RECEIVING_KEY")
    domain = os.environ.get("QUOTE_REPLY_DOMAIN", "").lower()
    if not key or not re.fullmatch(r"[a-z0-9.-]{3,190}", domain):
        raise SystemExit("Configurer RESEND_RECEIVING_KEY et QUOTE_REPLY_DOMAIN")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with httpx.Client(
        base_url="https://api.resend.com",
        headers={"Authorization": f"Bearer {key}"},
        timeout=15,
    ) as client:
        next_sync = 0.0
        while True:
            try:
                with SessionLocal() as db:
                    consume_events(db, client)
                    if time.monotonic() >= next_sync:
                        next_sync = time.monotonic() + (
                            120 if os.environ.get("QUOTE_WEBHOOK_ACTIVE") else 8
                        )
                        log.info(
                            "Réponses de devis importées : %s", sync(db, client, domain)
                        )
            except Exception as exc:  # noqa: BLE001 — conserver le point de reprise sans journaliser les messages
                log.error("Synchronisation impossible (%s)", type(exc).__name__)
            time.sleep(1)


if __name__ == "__main__":
    main()
