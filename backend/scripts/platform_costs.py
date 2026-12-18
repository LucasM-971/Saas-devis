"""Générer les dépenses récurrentes arrivées à échéance."""

from app.database import SessionLocal
from app.services.ai_meter import update_exchange_rate
from app.services.platform_finance import generate, today

if __name__ == "__main__":
    with SessionLocal.begin() as db:
        generate(db, today())
    try:
        update_exchange_rate()
    except Exception as exc:  # noqa: BLE001 - mesure auxiliaire, sans interruption du service
        print(
            f"Cours BCE indisponible ({type(exc).__name__}), dernier cours conservé",
            flush=True,
        )
