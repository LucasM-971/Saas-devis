"""Relance quotidienne des devis sans réponse (entreprises ayant activé l'option).

Usage : python -m scripts.relancer_devis
"""

import logging

from app.database import SessionLocal
from app.services.quote_reminders import send_due_quote_reminders


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    with SessionLocal() as db:
        report = send_due_quote_reminders(db)
    logging.getLogger("relances").info(
        "Relances de devis : %d envoyées, %d en échec, %d entreprise(s) au plafond",
        len(report.sent), len(report.failed), len(report.skipped_cap),
    )


if __name__ == "__main__":
    main()
