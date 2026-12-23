"""Le lien est le seul secret d'un devis : durée de vie, remplacement et abus."""

from datetime import UTC, date, datetime, timedelta

import pytest

import app.api.v1.public_quotes as public_api
import app.api.v1.quotes as quotes_api
from app.config import settings
from app.core.rate_limit import PUBLIC_QUOTE_LIMITER
from app.models import Company, Membership, Quote
from app.services import quote_links
from app.services.quote_pdf import PdfUnavailable
from tests.conftest import register
from tests.test_public_quotes import BASE, _envoyer
from tests.test_quote_send import BODY, FAKE_PDF, _quote_pret

NOW = datetime(2026, 3, 10, 14, 30)
CLIENT = {"firstName": "Alice", "lastName": "Martin", "address": "3 rue des Lilas, 69001 Lyon"}
ACCORD = {"agreed": True, "customer": CLIENT}
# Chaque route publique, avec un corps valide hors jeton.
ROUTES = [("view", {}), ("pdf", {}), ("accept", ACCORD), ("reject", {})]


def _devis(**champs) -> Quote:
    return Quote(**{"status": "sent", "created_at": NOW, "valid_until": date(2026, 3, 31), **champs})


def _statut(client, headers) -> dict:
    return client.get("/api/v1/quotes", headers=headers).json()[0]


# --- Durée de vie, sans base de données ---


@pytest.mark.parametrize(
    "valid_until, expiration",
    [
        # Le lien s'arrête à la fin du dernier jour de validité…
        (date(2026, 3, 15), datetime(2026, 3, 16)),
        (date(2026, 3, 10), datetime(2026, 3, 11)),
        # … et ne dépasse jamais 30 jours, même si le devis reste valable.
        (date(2026, 12, 31), NOW + timedelta(days=30)),
    ],
)
def test_expiration_du_lien(valid_until, expiration):
    quote = _devis(valid_until=valid_until)
    quote_links.issue_link(quote, NOW)
    assert quote.public_token_expires_at == expiration


def test_validite_par_defaut_trente_jours_apres_la_creation():
    assert quote_links.valid_until(_devis(valid_until=None)) == date(2026, 4, 9)


def test_lien_actif_jusqu_a_la_derniere_seconde():
    quote = _devis(valid_until=date(2026, 3, 15))
    quote_links.issue_link(quote, NOW)
    assert quote_links.is_link_active(quote, datetime(2026, 3, 15, 23, 59, 59))
    assert not quote_links.is_link_active(quote, datetime(2026, 3, 16))


@pytest.mark.parametrize("status", ["draft", "validated", "accepted", "rejected", "expired"])
def test_lien_inactif_hors_statut_envoye(status):
    quote = _devis()
    quote_links.issue_link(quote, NOW)
    assert quote_links.is_link_active(quote, NOW)
    quote.status = status
    assert not quote_links.is_link_active(quote, NOW)


def test_jeton_jamais_stocke_en_clair_et_ancien_code_efface():
    quote = _devis(public_token="ancien", public_decision_hash="ancien", public_decision_expires_at=NOW)
    token = quote_links.issue_link(quote, NOW)
    assert len(token) >= 43  # 32 octets aléatoires
    assert quote.public_token is None
    assert quote.public_token_hash == quote_links.digest(token) != token
    assert quote.public_decision_hash is None and quote.public_decision_expires_at is None
    assert quote_links.issue_link(quote, NOW) != token


def test_revocation_efface_toute_trace_du_lien():
    quote = _devis()
    quote_links.issue_link(quote, NOW)
    quote_links.revoke_link(quote)
    assert quote.public_token_hash is None and quote.public_token_expires_at is None
    assert not quote_links.is_link_active(quote, NOW)


# --- Routes publiques ---


@pytest.mark.parametrize("champs", [
    {"public_token_expires_at": datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=1)},
    {"sent_pdf": None},
], ids=["lien-expire", "sans-pdf"])
def test_lien_inutilisable_refuse_partout(client, db_sessionmaker, monkeypatch, champs):
    headers, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(quote_id))
        for champ, valeur in champs.items():
            setattr(quote, champ, valeur)
        db.commit()
    for path, body in ROUTES:
        assert client.post(f"{BASE}/{path}", json={**proof, **body}).status_code == 404, path
    assert _statut(client, headers)["status"] == "envoye"


def test_nouveau_lien_remplace_celui_de_l_email(client, monkeypatch):
    headers, quote_id, ancien = _envoyer(client, monkeypatch)
    r = client.post(f"/api/v1/quotes/{quote_id}/share-link", headers=headers)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    nouveau = {"token": r.json()["url"].rsplit("#", 1)[1]}

    for path, body in ROUTES:
        assert client.post(f"{BASE}/{path}", json={**ancien, **body}).status_code == 404, path
    assert client.post(f"{BASE}/view", json=nouveau).status_code == 200


def test_parcours_par_code_retire_sans_casser_une_page_deja_ouverte(client, monkeypatch):
    _, _, proof = _envoyer(client, monkeypatch)
    assert client.post(f"{BASE}/code", json=proof).status_code in (404, 405)
    # Une page chargée avant la mise à jour envoie encore un code : il est ignoré.
    r = client.post(f"{BASE}/view", json={**proof, "code": "ancien-code"})
    assert r.status_code == 200 and r.json()["state"] == "pending"


@pytest.mark.parametrize("token", [None, "", "x" * 101], ids=["absent", "vide", "trop-long"])
def test_jeton_mal_forme_rejete_en_422(client, token):
    for path, body in ROUTES:
        payload = body if token is None else {**body, "token": token}
        assert client.post(f"{BASE}/{path}", json=payload).status_code == 422, path


def test_essais_de_jetons_limites_par_ip(client, monkeypatch):
    _, _, proof = _envoyer(client, monkeypatch)
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    essais = [
        client.post(f"{BASE}/{ROUTES[i % 4][0]}", json={"token": f"essai-{i}", **ROUTES[i % 4][1]})
        for i in range(PUBLIC_QUOTE_LIMITER.limit)
    ]
    assert {r.status_code for r in essais} == {404}
    # La limite est commune aux quatre routes et bloque aussi un jeton valable.
    bloque = client.post(f"{BASE}/view", json=proof)
    assert bloque.status_code == 429 and int(bloque.headers["retry-after"]) >= 1


def test_consultation_sans_donnee_personnelle(client, monkeypatch):
    _, _, proof = _envoyer(client, monkeypatch)
    texte = client.post(f"{BASE}/view", json=proof).text
    for prive in (BODY["clientEmail"], BODY["clientAddress"], "Martin", proof["token"]):
        assert prive not in texte


# --- Décision du client ---


def test_email_connu_jamais_remplace_par_le_porteur_du_lien(client, db_sessionmaker, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    confirmations = []
    monkeypatch.setattr(public_api, "_confirm_to_client", lambda quote, _: confirmations.append(quote.customer_email))
    info = {**CLIENT, "email": "intrus@example.org", "phone": "0600000000"}
    r = client.post(f"{BASE}/accept", json={**proof, "agreed": True, "customer": info})
    assert r.status_code == 200
    assert confirmations == [BODY["clientEmail"]]
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(quote_id))
        assert quote.customer_email == BODY["clientEmail"]
        assert quote.customer_phone == "0600000000"


def test_coordonnees_nettoyees_et_facultatives_vides_ignorees(client, db_sessionmaker, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        db.get(Quote, int(quote_id)).customer_phone = "0478000000"
        db.commit()
    info = {**CLIENT, "lastName": "  Durand  ", "phone": "   ", "siteAddress": "  9 quai du Rhône  "}
    r = client.post(f"{BASE}/accept", json={**proof, "agreed": True, "customer": info})
    assert r.status_code == 200
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(quote_id))
        assert quote.customer_last_name == "Durand"
        assert quote.site_address == "9 quai du Rhône"
        assert quote.customer_phone == "0478000000"


def _pdf_en_panne(*args, **kwargs):
    raise PdfUnavailable("pango absent")


@pytest.mark.parametrize("corps, attendu", [
    (ACCORD, 503),
    ({"agreed": True}, 422),
    ({"agreed": True, "customer": {**CLIENT, "address": "   "}}, 422),
    ({"agreed": True, "customer": {**CLIENT, "email": "pas-un-email"}}, 422),
], ids=["pdf-en-panne", "sans-coordonnees", "adresse-vide", "email-invalide"])
def test_acceptation_echouee_laisse_le_devis_ouvert(client, db_sessionmaker, monkeypatch, corps, attendu):
    headers, quote_id, proof = _envoyer(client, monkeypatch)
    avis = []
    monkeypatch.setattr(public_api, "_notify_artisan", lambda *args, **kwargs: avis.append(args))
    monkeypatch.setattr(public_api, "_confirm_to_client", lambda *args: avis.append(args))
    monkeypatch.setattr(public_api, "render_quote_acceptance_pdf", _pdf_en_panne)
    assert client.post(f"{BASE}/accept", json={**proof, **corps}).status_code == attendu

    # Rien n'est enregistré ni annoncé : le client peut réessayer avec le même lien.
    assert _statut(client, headers)["status"] == "envoye"
    assert avis == []
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(quote_id))
        assert quote.customer_decision_at is None and quote.accepted_pdf is None
    assert client.post(f"{BASE}/view", json=proof).json()["state"] == "pending"


def test_refus_sans_motif_utile(client, monkeypatch):
    headers, _, proof = _envoyer(client, monkeypatch)
    assert client.post(f"{BASE}/reject", json={**proof, "reason": "x" * 1001}).status_code == 422
    assert client.post(f"{BASE}/reject", json={**proof, "reason": "   "}).status_code == 200
    devis = _statut(client, headers)
    assert devis["status"] == "refuse" and devis["customerRejectionReason"] is None


def test_motif_du_client_neutralise_dans_l_email_a_l_artisan(client, db_sessionmaker, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        db.get(Company, db.get(Quote, int(quote_id)).company_id).contact_email = "contact@acme.fr"
        db.commit()
    avis = []
    monkeypatch.setattr(public_api, "send_in_background", lambda **kwargs: avis.append(kwargs))
    motif = '<a href="https://piege.example">Cliquez</a>'
    assert client.post(f"{BASE}/reject", json={**proof, "reason": motif}).status_code == 200
    message, = avis
    assert message["to"] == "contact@acme.fr"
    assert motif not in message["html"]
    assert "&lt;a href=" in message["html"]


# --- Création et révocation côté entreprise ---


def test_lien_d_une_autre_entreprise_inaccessible(client, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    autre = register(client, email="b@bobco.fr", company_name="Bob & Co")
    path = f"/api/v1/quotes/{quote_id}/share-link"
    assert client.post(path, headers=autre).status_code == 404
    assert client.delete(path, headers=autre).status_code == 404
    assert client.post(f"{BASE}/view", json=proof).status_code == 200


def test_lecteur_ne_peut_ni_creer_ni_revoquer(client, db_sessionmaker, monkeypatch):
    headers, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        db.query(Membership).one().role = "viewer"
        db.commit()
    path = f"/api/v1/quotes/{quote_id}/share-link"
    assert client.post(path, headers=headers).status_code == 403
    assert client.delete(path, headers=headers).status_code == 403
    assert client.post(f"{BASE}/view", json=proof).status_code == 200


def test_lien_refuse_sans_adresse_verifiee(client, monkeypatch):
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda *args, **kwargs: FAKE_PDF)
    headers = register(client, verified=False)
    quote_id = _quote_pret(client, headers)
    assert client.post(f"/api/v1/quotes/{quote_id}/share-link", headers=headers).status_code == 403
    assert _statut(client, headers)["status"] == "pret"


def test_aucun_lien_apres_la_decision(client, monkeypatch):
    headers, quote_id, proof = _envoyer(client, monkeypatch)
    assert client.post(f"{BASE}/reject", json=proof).status_code == 200
    assert client.post(f"/api/v1/quotes/{quote_id}/share-link", headers=headers).status_code == 409
    assert _statut(client, headers)["status"] == "refuse"
