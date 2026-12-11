"""Relance quotidienne des factures en retard (entreprises ayant activé l'option).

Usage : python -m scripts.relancer_factures
"""

import logging

from app.database import SessionLocal
from app.services.invoice_reminders import send_due_reminders


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    with SessionLocal() as db:
        report = send_due_reminders(db)
    logging.getLogger("relances").info(
        "Relances : %d envoyées, %d en échec, %d entreprise(s) au plafond",
        len(report.sent), len(report.failed), len(report.skipped_cap),
    )


if __name__ == "__main__":
    main()
