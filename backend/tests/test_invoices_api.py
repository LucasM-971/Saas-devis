"""Factures : émises depuis un devis accepté, plafonnées au total du devis."""

from concurrent.futures import ThreadPoolExecutor

from tests.conftest import register

BODY = {
    "clientName": "Client Facture",
    "vatRate": 0.2,
    "lines": [{"label": "Peinture", "quantity": 10, "unitPrice": 100, "unit": "m2"}],
}  # total TTC : 1 200 €


def _quote(client, headers, accept=True):
    quote_id = client.post("/api/v1/quotes", json=BODY, headers=headers).json()["id"]
    if accept:
        for s in ("pret", "envoye", "accepte"):
            r = client.patch(f"/api/v1/quotes/{quote_id}/status", json={"status": s}, headers=headers)
            if r.status_code != 200:
                return None
    return quote_id


def test_acompte_puis_solde_et_paiement(client):
    headers = register(client)
    quote_id = _quote(client, headers)
    if quote_id is None:
        import pytest
        pytest.skip("envoi du devis indisponible dans cet environnement")

    r = client.post("/api/v1/invoices", json={"quoteId": quote_id, "kind": "acompte", "amount": 360}, headers=headers)
    assert r.status_code == 201
    acompte = r.json()
    assert acompte["reference"].startswith("FAC-")
    assert acompte["status"] == "emise"

    # Dépassement du reste à facturer refusé.
    r = client.post("/api/v1/invoices", json={"quoteId": quote_id, "amount": 900}, headers=headers)
    assert r.status_code == 409
    r = client.post("/api/v1/invoices", json={"quoteId": quote_id, "amount": 840}, headers=headers)
    assert r.status_code == 201

    r = client.patch(f"/api/v1/invoices/{acompte['id']}/status", json={"status": "payee"}, headers=headers)
    assert r.status_code == 200
    assert r.json()["paidOn"]
    # Une facture payée est figée.
    r = client.patch(f"/api/v1/invoices/{acompte['id']}/status", json={"status": "emise"}, headers=headers)
    assert r.status_code == 409

    assert len(client.get("/api/v1/invoices", headers=headers).json()) == 2


def test_devis_non_accepte_refuse(client):
    headers = register(client)
    quote_id = _quote(client, headers, accept=False)
    r = client.post("/api/v1/invoices", json={"quoteId": quote_id, "amount": 100}, headers=headers)
    assert r.status_code == 409


def test_isolation_entre_entreprises(client):
    headers = register(client)
    quote_id = _quote(client, headers, accept=False)
    other = register(client, email="autre@example.com")
    r = client.post("/api/v1/invoices", json={"quoteId": quote_id, "amount": 100}, headers=other)
    assert r.status_code == 404


def test_pdf_facture_mentions_et_deduction_acompte(client):
    from datetime import date
    from decimal import Decimal

    from app.models import Company, Invoice, Quote, QuoteLine
    from app.services.invoice_pdf import invoice_vat, render_invoice_html

    company = Company(name="Acme", siret="123", address="1 rue A", insurance_name="AXA",
                      vat_exempt=False, default_vat_rate=Decimal("0.2"))
    quote = Quote(reference="DEV-2026-0001", customer_first_name="Jean", customer_address="2 rue B",
                  subtotal=Decimal(1000), total=Decimal(1200), tax_rate=Decimal(20),
                  discount_value=Decimal(0))
    quote.lines = [QuoteLine(label="Peinture", unit="m2", quantity=Decimal(10),
                             unit_price=Decimal(100), line_total=Decimal(1000), position=0)]
    acompte = Invoice(reference="FAC-2026-0001", kind="deposit", status="paid", amount=Decimal(360),
                      issued_on=date(2026, 1, 2), paid_on=date(2026, 1, 3), customer_name="Jean")
    solde = Invoice(reference="FAC-2026-0002", kind="final", status="issued", amount=Decimal(840),
                    issued_on=date(2026, 2, 1), customer_name="Jean")

    vat = invoice_vat(solde, quote, company)
    assert vat[0].base + vat[0].amount == Decimal(840)
    assert vat[0].amount == Decimal("140.00")

    html = render_invoice_html(solde, quote, company, [acompte])
    for needle in ("FAC-2026-0002", "SIRET : 123", "2 rue B", "−360,00 €", "840,00 €",
                   "L441-10", "40 €", "escompte", "Assurance décennale", "DEV-2026-0001"):
        assert needle in html, needle
    assert "Facture d'acompte" in render_invoice_html(acompte, quote, company)


def test_pdf_endpoint(client):
    import pytest

    headers = register(client)
    quote_id = _quote(client, headers)
    if quote_id is None:
        pytest.skip("envoi du devis indisponible dans cet environnement")
    inv = client.post("/api/v1/invoices", json={"quoteId": quote_id, "amount": 1200}, headers=headers).json()
    r = client.get(f"/api/v1/invoices/{inv['id']}/pdf", headers=headers)
    if r.status_code == 503:
        pytest.skip("WeasyPrint absent")
    assert r.status_code == 200
    assert r.content.startswith(b"%PDF")


# --- Cas supplémentaires ---------------------------------------------------


def _accepted_or_skip(client, headers):
    import pytest

    quote_id = _quote(client, headers)
    if quote_id is None:
        pytest.skip("envoi du devis indisponible dans cet environnement")
    return quote_id


def _create(client, headers, quote_id, amount, kind="solde"):
    return client.post(
        "/api/v1/invoices", json={"quoteId": quote_id, "kind": kind, "amount": amount}, headers=headers
    )


def test_facturation_et_statuts_concurrents(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    for value in (0.001, "1.235", "Infinity"):
        assert _create(client, headers, quote_id, value).status_code == 422
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(_create, client, headers, quote_id, 800, "acompte") for _ in range(2)]
    assert sorted(r.result().status_code for r in requests) == [201, 409]
    invoice, = client.get("/api/v1/invoices", headers=headers).json()
    assert invoice["amount"] == 800
    # Deux avoirs totaux simultanés : un seul passe.
    path = f"/api/v1/invoices/{invoice['id']}/credit-note"
    with ThreadPoolExecutor(max_workers=2) as pool:
        changes = [pool.submit(client.post, path, headers=headers, json={"reason": "Doublon"})
                   for _ in range(2)]
    assert sorted(r.result().status_code for r in changes) == [201, 409]


def test_references_sequentielles(client):
    from datetime import date

    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    a = _create(client, headers, quote_id, 100, "acompte").json()
    b = _create(client, headers, quote_id, 100, "acompte").json()
    year = date.today().year
    assert a["reference"] == f"FAC-{year}-0001"
    assert b["reference"] == f"FAC-{year}-0002"
    assert a["quoteReference"] and a["clientName"] == "Client Facture"


def test_avoir_total_annule_et_libere_le_reste_a_facturer(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 1200).json()
    assert _create(client, headers, quote_id, 1).status_code == 409

    # L'annulation directe n'existe plus : il faut un avoir.
    r = client.patch(f"/api/v1/invoices/{inv['id']}/status", json={"status": "annulee"}, headers=headers)
    assert r.status_code == 422
    r = client.post(f"/api/v1/invoices/{inv['id']}/credit-note", json={"reason": "Erreur"}, headers=headers)
    assert r.status_code == 201
    avoir = r.json()
    assert avoir["reference"].startswith("AV-")
    assert avoir["kind"] == "avoir"
    assert avoir["amount"] == 1200
    assert avoir["creditedInvoiceReference"] == inv["reference"]
    assert avoir["documentArchived"]

    invoices = {i["id"]: i for i in client.get("/api/v1/invoices", headers=headers).json()}
    assert invoices[inv["id"]]["status"] == "annulee"
    assert invoices[inv["id"]]["creditedAmount"] == 1200
    # Facture compensée : figée, plus d'avoir possible, ne compte plus dans le facturé.
    r = client.patch(f"/api/v1/invoices/{inv['id']}/status", json={"status": "payee"}, headers=headers)
    assert r.status_code == 409
    r = client.post(f"/api/v1/invoices/{inv['id']}/credit-note", json={"reason": "Encore"}, headers=headers)
    assert r.status_code == 409
    # Un avoir ne se paie pas et ne se corrige pas.
    r = client.patch(f"/api/v1/invoices/{avoir['id']}/status", json={"status": "payee"}, headers=headers)
    assert r.status_code == 409
    r = client.post(f"/api/v1/invoices/{avoir['id']}/credit-note", json={"reason": "Non"}, headers=headers)
    assert r.status_code == 409
    assert _create(client, headers, quote_id, 1200).status_code == 201


def test_avoir_partiel(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 1200).json()

    url = f"/api/v1/invoices/{inv['id']}/credit-note"
    assert client.post(url, json={"reason": "Remise", "amount": 1300}, headers=headers).status_code == 409
    assert client.post(url, json={"reason": "x"}, headers=headers).status_code == 422
    r = client.post(url, json={"reason": "Remise", "amount": 200}, headers=headers)
    assert r.status_code == 201
    # La facture reste due ; l'avoir libère 200 € à refacturer, pas plus.
    invoices = {i["id"]: i for i in client.get("/api/v1/invoices", headers=headers).json()}
    assert invoices[inv["id"]]["status"] == "emise"
    assert invoices[inv["id"]]["creditedAmount"] == 200
    assert _create(client, headers, quote_id, 201).status_code == 409
    assert _create(client, headers, quote_id, 200).status_code == 201
    # Le solde de l'avoir est plafonné au reste de la facture.
    assert client.post(url, json={"reason": "Reste", "amount": 1001}, headers=headers).status_code == 409
    r = client.post(url, json={"reason": "Reste"}, headers=headers)
    assert r.status_code == 201 and r.json()["amount"] == 1000


def test_avoir_sur_facture_payee(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 1200).json()
    client.patch(f"/api/v1/invoices/{inv['id']}/status", json={"status": "payee"}, headers=headers)
    r = client.post(f"/api/v1/invoices/{inv['id']}/credit-note", json={"reason": "Remboursement"}, headers=headers)
    assert r.status_code == 201
    # Payée puis remboursée : elle reste payée, l'avoir porte le remboursement.
    invoices = {i["id"]: i for i in client.get("/api/v1/invoices", headers=headers).json()}
    assert invoices[inv["id"]]["status"] == "payee"


def test_transition_vers_emise_refusee(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 500).json()
    r = client.patch(f"/api/v1/invoices/{inv['id']}/status", json={"status": "emise"}, headers=headers)
    assert r.status_code == 409


def test_validation_entrees(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    assert _create(client, headers, quote_id, 0).status_code == 422
    assert _create(client, headers, quote_id, -10).status_code == 422
    assert _create(client, headers, "abc", 10).status_code == 404
    assert _create(client, headers, "999999", 10).status_code == 404
    r = client.post(
        "/api/v1/invoices", json={"quoteId": quote_id, "kind": "autre", "amount": 10}, headers=headers
    )
    assert r.status_code == 422
    r = client.patch("/api/v1/invoices/999999/status", json={"status": "payee"}, headers=headers)
    assert r.status_code == 404


def test_isolation_facture_existante(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 300).json()
    other = register(client, email="autre@example.com")
    assert client.get("/api/v1/invoices", headers=other).json() == []
    r = client.patch(f"/api/v1/invoices/{inv['id']}/status", json={"status": "payee"}, headers=other)
    assert r.status_code == 404
    assert client.get(f"/api/v1/invoices/{inv['id']}/pdf", headers=other).status_code == 404


def test_sans_authentification(client):
    assert client.get("/api/v1/invoices").status_code == 401
    assert client.post("/api/v1/invoices", json={"quoteId": "1", "amount": 1}).status_code == 401


def test_tva_exoneree_et_sans_devis():
    from datetime import date
    from decimal import Decimal

    from app.models import Company, Invoice
    from app.services.invoice_pdf import invoice_vat

    inv = Invoice(reference="FAC-1", kind="final", status="issued", amount=Decimal(120),
                  issued_on=date(2026, 1, 1))
    exempt = Company(name="A", vat_exempt=True, default_vat_rate=Decimal("0.2"))
    assert invoice_vat(inv, None, exempt) == []

    # Devis supprimé : taux par défaut de l'entreprise, HT + TVA = TTC.
    company = Company(name="B", vat_exempt=False, default_vat_rate=Decimal("0.2"))
    [v] = invoice_vat(inv, None, company)
    assert v.rate == Decimal(20)
    assert v.base == Decimal("100.00") and v.amount == Decimal("20.00")


def test_tva_prorata_arrondi_au_centime():
    from datetime import date
    from decimal import Decimal

    from app.models import Company, Invoice, Quote, QuoteLine
    from app.services.invoice_pdf import invoice_vat

    company = Company(name="A", vat_exempt=False, default_vat_rate=Decimal("0.2"))
    quote = Quote(reference="DEV-1", subtotal=Decimal(1000), total=Decimal(1200),
                  tax_rate=Decimal(20), discount_value=Decimal(0))
    quote.lines = [QuoteLine(label="x", unit="u", quantity=Decimal(1), unit_price=Decimal(1000),
                             line_total=Decimal(1000), position=0)]
    for amount in ("333.33", "0.01", "1199.99"):
        inv = Invoice(reference="F", kind="deposit", status="issued", amount=Decimal(amount),
                      issued_on=date(2026, 1, 1))
        vat = invoice_vat(inv, quote, company)
        assert sum(v.base + v.amount for v in vat) == Decimal(amount), amount


def _facture_emise(client, headers, db_sessionmaker, email="client@example.fr"):
    """Facture d'un devis accepté, statut forcé en base (sans passer par l'envoi du devis)."""
    from app.models import Quote

    body = {**BODY, "clientEmail": email} if email else BODY
    quote_id = client.post("/api/v1/quotes", json=body, headers=headers).json()["id"]
    with db_sessionmaker() as db:
        db.get(Quote, int(quote_id)).status = "accepted"
        db.commit()
    r = client.post("/api/v1/invoices", json={"quoteId": quote_id, "amount": 360, "kind": "acompte"}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


def _fake_envoi_facture(monkeypatch) -> list[dict]:
    import app.api.v1.invoices as invoices_api

    sent: list[dict] = []
    monkeypatch.setattr(invoices_api, "render_invoice_pdf", lambda *a, **kw: b"%PDF")
    monkeypatch.setattr(
        invoices_api, "send_invoice_email", lambda inv, **kw: sent.append(kw)
    )
    return sent


def test_envoi_facture_par_email(client, db_sessionmaker, monkeypatch):
    sent = _fake_envoi_facture(monkeypatch)
    headers = register(client)
    invoice = _facture_emise(client, headers, db_sessionmaker)
    assert invoice["clientEmail"] == "client@example.fr"
    assert invoice["sentAt"] is None

    r = client.post(f"/api/v1/invoices/{invoice['id']}/send", json={}, headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["sentAt"] and r.json()["sentTo"] == "client@example.fr"
    assert sent[0]["to"] == "client@example.fr"

    # Renvoi (relance) vers une autre adresse.
    r = client.post(f"/api/v1/invoices/{invoice['id']}/send", json={"to": "compta@example.fr"}, headers=headers)
    assert r.status_code == 200
    assert r.json()["sentTo"] == "compta@example.fr"


def test_facture_figee_apres_changement_des_paiements(client, db_sessionmaker, monkeypatch):
    import app.services.invoice_mailer as invoice_mailer

    headers = register(client)
    password = {"paymentPassword": "motdepasse1234!"}
    settings_url = "/api/v1/companies/current"
    original = "https://paiement.example.fr/original"
    replacement = "https://paiement.example.fr/nouveau"
    assert client.patch(settings_url, headers=headers, json={
        **password, "paymentMethods": ["lien"], "paymentLinkUrl": original,
    }).status_code == 200
    invoice = _facture_emise(client, headers, db_sessionmaker)
    assert invoice["documentArchived"]
    path = f"/api/v1/invoices/{invoice['id']}"
    pdf = client.get(f"{path}/pdf", headers=headers).content
    assert pdf.startswith(b"%PDF")
    assert client.patch(settings_url, headers=headers, json={
        **password, "paymentLinkUrl": replacement,
    }).status_code == 200

    mail = {}
    monkeypatch.setattr(invoice_mailer, "send_email", lambda **kwargs: mail.update(kwargs))
    assert client.post(f"{path}/send", headers=headers, json={}).status_code == 200
    assert original in mail["html"] and replacement not in mail["html"]
    assert mail["attachments"][0][1] == pdf
    assert client.get(f"{path}/pdf", headers=headers).content == pdf


def test_une_facture_historique_exige_son_original(client, db_sessionmaker, monkeypatch):
    from app.models import Invoice

    headers = register(client)
    invoice = _facture_emise(client, headers, db_sessionmaker)
    with db_sessionmaker() as db:
        historical_invoice = db.get(Invoice, int(invoice["id"]))
        original = historical_invoice.document_pdf
        historical_invoice.document_pdf = None
        historical_invoice.document_snapshot = None
        db.commit()
    path = f"/api/v1/invoices/{invoice['id']}"
    assert client.get(f"{path}/pdf", headers=headers).status_code == 409
    assert client.post(f"{path}/send", headers=headers, json={}).status_code == 409

    archive_path = f"/api/v1/invoices/archive/{invoice['id']}"
    from types import SimpleNamespace
    monkeypatch.setattr("app.services.archive_check.subprocess.run", lambda *a, **kw: SimpleNamespace(returncode=2))
    files = {"file": ("original.pdf", original, "application/pdf")}
    assert client.post(archive_path, headers=headers, data={"password": "invalide"}, files=files).status_code == 422
    assert client.post(archive_path, headers=headers, data={"password": "motdepasse1234!"}, files=files).status_code == 503
    assert client.get(f"{path}/pdf", headers=headers).status_code == 409
    monkeypatch.setattr("app.services.archive_check.subprocess.run", lambda *a, **kw: SimpleNamespace(returncode=0))
    assert client.post(archive_path, headers=headers, data={"password": "motdepasse1234!"}, files=files).status_code == 200
    assert client.get(f"{path}/pdf", headers=headers).content == original
    assert client.post(archive_path, headers=headers, data={"password": "motdepasse1234!"}, files=files).status_code == 409


def test_envoi_facture_refus(client, db_sessionmaker, monkeypatch):
    _fake_envoi_facture(monkeypatch)
    headers = register(client)
    invoice = _facture_emise(client, headers, db_sessionmaker, email=None)

    # Pas d'e-mail client ni d'adresse fournie.
    r = client.post(f"/api/v1/invoices/{invoice['id']}/send", json={}, headers=headers)
    assert r.status_code == 422

    # Autre entreprise.
    other = register(client, email="autre@example.com")
    r = client.post(f"/api/v1/invoices/{invoice['id']}/send", json={"to": "x@example.fr"}, headers=other)
    assert r.status_code == 404

    # Facture annulée.
    client.post(f"/api/v1/invoices/{invoice['id']}/credit-note", json={"reason": "Erreur"}, headers=headers)
    r = client.post(f"/api/v1/invoices/{invoice['id']}/send", json={"to": "x@example.fr"}, headers=headers)
    assert r.status_code == 409


def test_encaissements_partiels(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 1200).json()
    url = f"/api/v1/invoices/{inv['id']}/payments"

    r = client.post(url, json={"amount": 500, "method": "cheque", "note": "Chèque n° 12"}, headers=headers)
    assert r.status_code == 201
    body = r.json()
    assert body["status"] == "emise"
    assert body["paidAmount"] == 500
    assert body["payments"][0]["method"] == "cheque"
    # Pas plus que le reste dû, pas de date future.
    assert client.post(url, json={"amount": 701}, headers=headers).status_code == 409
    assert client.post(url, json={"amount": 10, "paidOn": "2999-01-01"}, headers=headers).status_code == 422

    # Le reste dû solde la facture.
    r = client.post(url, json={}, headers=headers)
    assert r.status_code == 201
    body = r.json()
    assert body["status"] == "payee" and body["paidAmount"] == 1200 and body["paidOn"]
    assert client.post(url, json={"amount": 1}, headers=headers).status_code == 409

    # Supprimer un encaissement erroné rend la facture de nouveau due.
    r = client.delete(f"{url}/{body['payments'][1]['id']}", headers=headers)
    assert r.status_code == 200
    assert r.json()["status"] == "emise" and r.json()["paidOn"] is None
    other = register(client, email="autre-paiement@example.com")
    assert client.delete(f"{url}/{body['payments'][0]['id']}", headers=other).status_code == 404


def test_encaissement_et_avoir(client):
    headers = register(client)
    quote_id = _accepted_or_skip(client, headers)
    inv = _create(client, headers, quote_id, 1200).json()
    url = f"/api/v1/invoices/{inv['id']}/payments"
    client.post(url, json={"amount": 1000}, headers=headers)
    # Avoir sur le reste : facture soldée (encaissé + avoir = montant).
    r = client.post(f"/api/v1/invoices/{inv['id']}/credit-note", json={"reason": "Geste", "amount": 200}, headers=headers)
    assert r.status_code == 201
    invoices = {i["id"]: i for i in client.get("/api/v1/invoices", headers=headers).json()}
    assert invoices[inv["id"]]["status"] == "payee"
    assert invoices[inv["id"]]["paidAmount"] == 1000

    # Marquer payée encaisse tout le reste dû.
    inv2 = _create(client, headers, quote_id, 200).json()
    client.post(f"/api/v1/invoices/{inv2['id']}/payments", json={"amount": 50}, headers=headers)
    r = client.patch(f"/api/v1/invoices/{inv2['id']}/status", json={"status": "payee"}, headers=headers)
    assert r.status_code == 200
    assert r.json()["paidAmount"] == 200 and len(r.json()["payments"]) == 2
