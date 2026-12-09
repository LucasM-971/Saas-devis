"""Taille des requêtes : 413 {"code": 90413} avant lecture du corps, lisible par le dashboard."""

from app.config import settings
from app.core.http_security import BodySizeLimitMiddleware
from tests.conftest import register

MIB = 1024 * 1024
JSON = {"content-type": "application/json"}


def test_taille_annoncee_trop_grande_refusee_sans_lecture(client):
    origin = settings.frontend_url.rstrip("/")
    r = client.post(
        "/api/v1/auth/login", content=b"x" * (2 * MIB + 1), headers={**JSON, "Origin": origin}
    )
    assert r.status_code == 413
    assert r.json() == {"code": 90413}
    # En-têtes CORS présents : le dashboard lit le code au lieu d'une erreur réseau.
    assert r.headers["access-control-allow-origin"] == origin


def test_envoi_par_morceaux_coupe_pendant_la_lecture(client):
    def morceaux():
        for _ in range(3):
            yield b"x" * MIB

    r = client.post("/api/v1/auth/login", content=morceaux(), headers=JSON)
    assert r.status_code == 413
    assert r.json() == {"code": 90413}


def test_limites_par_route(client):
    headers = register(client)

    # Modèle de devis : 3 Mio passent la limite (12 Mio) et arrivent jusqu'au schéma.
    r = client.patch(
        "/api/v1/quote-templates", json={"footerText": "x" * (3 * MIB)}, headers=headers
    )
    assert r.status_code == 422
    r = client.patch(
        "/api/v1/quote-templates", content=b"x" * (12 * MIB + 1), headers={**headers, **JSON}
    )
    assert r.status_code == 413

    # Import : au-delà du fichier maximal (5 Mio) et de son enveloppe multipart.
    r = client.post(
        "/api/v1/quotes/import",
        files={"file": ("devis.pdf", b"x" * (6 * MIB), "application/pdf")},
        headers=headers,
    )
    assert r.status_code == 413
    assert r.json() == {"code": 90413}


def test_requete_normale_inchangee(client):
    r = client.post("/api/v1/auth/login", json={"email": "inconnu@acme.fr", "password": "x" * 12})
    assert r.status_code == 401


def test_premier_prefixe_qui_correspond():
    mw = BodySizeLimitMiddleware(app=None, default=10, limits=(("/api/v1/a", 20),))
    assert mw.limit_for("/api/v1/a/b") == 20
    assert mw.limit_for("/api/v1/b") == 10
