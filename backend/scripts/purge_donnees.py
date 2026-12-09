"""Purge quotidienne des données arrivées en fin de conservation (RGPD art. 5.1.e).

Usage : python -m scripts.purge_donnees
"""

import logging

from app.database import SessionLocal
from app.services.retention import purge


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    with SessionLocal() as db:
        report = purge(db)
    logging.getLogger("purge").info("Purge RGPD : %s", report.counts)


if __name__ == "__main__":
    main()
