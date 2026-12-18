# Image du backend FastAPI
FROM python:3.15-slim

# Dépendances système de WeasyPrint (PDF) + curl pour le healthcheck
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 \
    libpangoft2-1.0-0 \
    libharfbuzz0b \
    libharfbuzz-subset0 \
    libgdk-pixbuf-2.0-0 \
    libffi8 \
    shared-mime-info \
    fonts-dejavu-core \
    curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# Alembic (env.py) et scripts.* importent le package "app" depuis /app.
ENV PYTHONPATH=/app PYTHONUNBUFFERED=1

# Une install ratée doit faire échouer le build
COPY requirements.lock .
RUN pip install --no-cache-dir --require-hashes -r requirements.lock

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini entrypoint.sh ./
COPY scripts/platform_costs.py scripts/purge_donnees.py scripts/factures_recurrentes.py scripts/relancer_factures.py scripts/relancer_devis.py scripts/reponses_devis.py ./scripts/

# L'API n'a aucune raison de tourner root dans le conteneur.
RUN useradd --create-home appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# alembic upgrade head puis uvicorn — voir entrypoint.sh.
ENTRYPOINT ["./entrypoint.sh"]
