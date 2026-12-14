"""Émission quotidienne des factures récurrentes arrivées à échéance.

Usage : python -m scripts.factures_recurrentes
"""

import logging

from app.database import SessionLocal
from app.services.recurring_invoices import run_due


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    with SessionLocal() as db:
        report = run_due(db)
    logging.getLogger("recurrentes").info(
        "Factures récurrentes : %d émises, %d envoyées, %d en échec",
        len(report.issued), len(report.sent), len(report.failed),
    )


if __name__ == "__main__":
    main()
