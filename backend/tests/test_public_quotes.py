"""Consultation des devis et séparation du document d'origine et de la décision."""

import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

import app.api.v1.public_quotes as public_api
import app.api.v1.quotes as quotes_api
from app.models import Company, Quote
from app.services.quote_links import digest
from tests.conftest import register
from tests.test_quote_send import FAKE_PDF, _quote_pret

BASE = "/api/v1/public/quotes"
ACCEPTED_PDF = b"%PDF-accepted"
CUSTOMER = {"firstName": "Alice", "lastName": "Martin", "address": "3 rue des Lilas, 69001 Lyon"}


def _envoyer(client, monkeypatch) -> tuple[dict, str, dict]:
    mail = {}
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda *args, **kwargs: FAKE_PDF)
    monkeypatch.setattr(quotes_api, "send_quote_email", lambda *args, **kwargs: mail.update(kwargs))
    monkeypatch.setattr(public_api, "send_in_background", lambda **kwargs: None)
    monkeypatch.setattr(public_api, "_confirm_to_client", lambda *args: None)
    monkeypatch.setattr(public_api, "render_quote_acceptance_pdf", lambda *args: ACCEPTED_PDF)
    headers = register(client)
    quote_id = _quote_pret(client, headers)
    assert client.post(f"/api/v1/quotes/{quote_id}/send", headers=headers).status_code == 200
    return headers, quote_id, {"token": mail["respond_url"].rsplit("#", 1)[1]}


def test_le_lien_suffit_pour_consulter_et_telecharger(client, db_sessionmaker, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(quote_id))
        assert quote.public_token is None
        assert quote.public_token_hash == digest(proof["token"])
        assert quote.valid_until == quote.created_at.date() + timedelta(days=30)

    response = client.post(f"{BASE}/view", json=proof)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    view = response.json()
    assert view["state"] == "pending" and view["hasPdf"] and view["hasCustomerEmail"]
    assert "customer" not in view and "clientName" not in view
    assert client.post(f"{BASE}/pdf", json=proof).content == FAKE_PDF


def test_jeton_inconnu_404(client, caplog):
    token = "jeton-de-test-jamais-journalise"
    assert client.post(f"{BASE}/view", json={"token": token}).status_code == 404
    assert client.get(f"{BASE}/{token}").status_code == 404
    assert token not in caplog.text


def test_lien_suspendu_avec_son_entreprise(client, db_sessionmaker, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        db.get(Company, db.get(Quote, quote_id).company_id).is_active = False
        db.commit()
    for path in ("view", "pdf", "reject"):
        assert client.post(f"{BASE}/{path}", json=proof).status_code == 404


def test_decisions_simultanees_une_seule_confirmation(client, monkeypatch):
    headers, _, proof = _envoyer(client, monkeypatch)
    confirmations = []
    monkeypatch.setattr(public_api, "_notify_artisan", lambda *args, accepted: confirmations.append(accepted))
    with ThreadPoolExecutor(max_workers=2) as pool:
        yes = pool.submit(client.post, f"{BASE}/accept", json={**proof, "agreed": True, "customer": CUSTOMER})
        no = pool.submit(client.post, f"{BASE}/reject", json=proof)
    assert sorted([yes.result().status_code, no.result().status_code]) == [200, 404]
    saved = client.get("/api/v1/quotes", headers=headers).json()[0]["status"]
    assert saved == ("accepte" if yes.result().status_code == 200 else "refuse")
    assert confirmations == [yes.result().status_code == 200]


def test_acceptation_exige_la_case(client, monkeypatch):
    _, _, proof = _envoyer(client, monkeypatch)
    assert client.post(f"{BASE}/accept", json={**proof, "agreed": False}).status_code == 422


def test_acceptation_exige_les_informations_du_client(client, db_sessionmaker, monkeypatch):
    # Le devis porte déjà un nom et une adresse saisis par l'artisan : le client écrit les siens.
    _, quote_id, proof = _envoyer(client, monkeypatch)
    for missing in CUSTOMER:
        r = client.post(f"{BASE}/accept", json={**proof, "agreed": True, "customer": {**CUSTOMER, missing: " "}})
        assert r.status_code == 422 and r.json()["code"] == 30010
    assert client.post(f"{BASE}/accept", json={**proof, "agreed": True}).status_code == 422
    with db_sessionmaker() as db:
        quote = db.get(Quote, int(quote_id))
        assert quote.status == "sent" and quote.customer_decision_at is None


def test_acceptation_transmet_le_fuseau_du_client(client, monkeypatch):
    _, _, proof = _envoyer(client, monkeypatch)
    zones = []
    monkeypatch.setattr(
        public_api, "render_quote_acceptance_pdf", lambda quote, zone: zones.append(zone) or ACCEPTED_PDF
    )
    r = client.post(f"{BASE}/accept", json={
        **proof, "agreed": True, "customer": CUSTOMER, "timeZone": "America/Guadeloupe"})
    assert r.status_code == 200
    assert zones == ["America/Guadeloupe"]


def test_acceptation_fige_les_deux_documents_et_ferme_le_lien(client, db_sessionmaker, monkeypatch):
    headers, quote_id, proof = _envoyer(client, monkeypatch)
    r = client.post(f"{BASE}/accept", json={**proof, "agreed": True, "customer": CUSTOMER})
    assert r.status_code == 200
    assert r.json()["state"] == "accepted"
    assert r.json()["decidedAt"].endswith("Z")
    assert base64.b64decode(r.json()["signedPdf"]) == ACCEPTED_PDF

    q = client.get("/api/v1/quotes", headers=headers).json()[0]
    assert q["status"] == "accepte" and q["customerDecisionAt"]
    assert not q["publicLinkActive"]
    assert client.post(f"{BASE}/reject", json=proof).status_code == 404
    assert client.post(f"{BASE}/pdf", json=proof).status_code == 404
    for version, contents in [("issued", FAKE_PDF), ("accepted", ACCEPTED_PDF)]:
        path = f"/api/v1/quotes/{quote_id}/document/{version}"
        assert client.get(path, headers=headers).content == contents


def test_refus_avec_motif(client, monkeypatch):
    headers, _, proof = _envoyer(client, monkeypatch)
    r = client.post(f"{BASE}/reject", json={**proof, "reason": "Trop cher"})
    assert r.status_code == 200
    assert r.json()["state"] == "rejected"
    q = client.get("/api/v1/quotes", headers=headers).json()[0]
    assert q["customerRejectionReason"] == "Trop cher"


def test_devis_perime_inaccessible(client, db_sessionmaker, monkeypatch):
    _, quote_id, proof = _envoyer(client, monkeypatch)
    with db_sessionmaker() as db:
        db.get(Quote, int(quote_id)).valid_until = date.today() - timedelta(days=1)
        db.commit()
    assert client.post(f"{BASE}/view", json=proof).status_code == 404
    assert client.post(f"{BASE}/accept", json={**proof, "agreed": True}).status_code == 404


def test_lien_partage_sans_email_client_et_revocation(client, db_sessionmaker, monkeypatch):
    monkeypatch.setattr(quotes_api, "render_quote_pdf", lambda *args, **kwargs: FAKE_PDF)
    monkeypatch.setattr(public_api, "render_quote_acceptance_pdf", lambda *args: ACCEPTED_PDF)
    monkeypatch.setattr(public_api, "send_in_background", lambda **kwargs: None)
    monkeypatch.setattr(public_api, "_confirm_to_client", lambda *args: None)
    headers = register(client)
    body = {"clientName": "Bob", "vatRate": 0.2,
            "lines": [{"label": "Peinture", "quantity": 1, "unitPrice": 100, "unit": "unit"}]}
    quote_id = client.post("/api/v1/quotes", json=body, headers=headers).json()["id"]
    path = f"/api/v1/quotes/{quote_id}/share-link"
    assert client.post(path, headers=headers).status_code == 409
    client.patch(f"/api/v1/quotes/{quote_id}/status", json={"status": "pret"}, headers=headers)

    first = client.post(path, headers=headers).json()
    token = first["url"].rsplit("#", 1)[1]
    assert client.post(f"{BASE}/view", json={"token": token}).json()["hasCustomerEmail"] is False
    assert client.delete(path, headers=headers).status_code == 204
    assert client.post(f"{BASE}/view", json={"token": token}).status_code == 404
    second = client.post(path, headers=headers).json()
    assert set(second) == {"url"}
    proof = {"token": second["url"].rsplit("#", 1)[1]}

    assert client.post(f"{BASE}/accept", json={**proof, "agreed": True}).status_code == 422
    info = {"firstName": "Bob", "lastName": "Durand", "email": "bob@example.fr", "address": "1 rue Haute, 75001 Paris"}
    r = client.post(f"{BASE}/accept", json={**proof, "agreed": True, "customer": info})
    assert r.status_code == 200
    with db_sessionmaker() as db:
        q = db.get(Quote, int(quote_id))
        assert q.customer_address == info["address"]
        assert q.customer_email == info["email"]
        assert q.sent_pdf == FAKE_PDF and q.accepted_pdf == ACCEPTED_PDF


def test_acceptation_facturation_et_rapprochement_des_exports(client, monkeypatch):
    import csv
    from decimal import Decimal

    headers, quote_id, proof = _envoyer(client, monkeypatch)
    assert client.post(f"{BASE}/accept", json={**proof, "agreed": True, "customer": CUSTOMER}).status_code == 200
    response = client.post("/api/v1/invoices", headers=headers, json={"quoteId": quote_id, "amount": 1296})
    assert response.status_code == 201, response.text
    invoice = response.json()
    paid = client.patch(f"/api/v1/invoices/{invoice['id']}/status", headers=headers, json={"status": "payee"})
    assert paid.status_code == 200, paid.text

    def rows(fmt, delimiter):
        export = client.get("/api/v1/invoices/export", params={"format": fmt}, headers=headers)
        assert export.status_code == 200, export.text
        return list(csv.DictReader(export.content.decode("utf-8-sig").splitlines(), delimiter=delimiter))

    sale, = rows("csv", ";")
    assert sale["Référence"] == invoice["reference"]
    assert sale["Montant HT"] == "1080,00" and sale["TVA"] == "216,00"
    assert sale["Montant TTC"] == sale["Encaissé"] == "1296,00"
    entries = rows("fec", "\t")
    assert {row["PieceRef"] for row in entries} == {sale["Référence"]}
    for journal in ("VT", "BQ"):
        for column in ("Debit", "Credit"):
            total = sum(Decimal(row[column].replace(",", ".")) for row in entries if row["JournalCode"] == journal)
            assert total == Decimal("1296.00")
