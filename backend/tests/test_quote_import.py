"""Import de devis : parsing heuristique (sans LLM) + endpoint /quotes/import."""

import io
from zipfile import ZipFile

import pytest

from app.services import quote_import as qi
from tests.conftest import register

# ─── Analyse des nombres (formats FR / EN / devises) ───────────────────────────


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("25", 25.0),
        ("25,00", 25.0),
        ("25.00", 25.0),
        ("1 234,56", 1234.56),
        ("1.234,56", 1234.56),
        ("1,234.56", 1234.56),
        ("1 234,00 €", 1234.0),
        ("50 €", 50.0),
        ("", None),
        ("abc", None),
        ("20%", None),  # pourcentage : jamais un montant
    ],
)
def test_to_number(raw, expected):
    if expected is None and raw == "20%":
        # % exclu au niveau cellule
        assert not qi._looks_numeric(raw)
    else:
        assert qi._to_number(raw) == expected


# ─── Parsing heuristique d'un tableau (rendu façon DOCX : cellules « | ») ───────

TABLE_TEXT = """Devis n° 2026-0007
Client : Jean Dupont
jean.dupont@example.fr
TVA : 10 %

Désignation | Unité | Qté | P.U. HT | Total HT
Peinture murs et plafond | m² | 50 | 25,00 | 1 250,00
Pose de parquet | m² | 30 | 45,50 | 1 365,00
Forfait déplacement | forfait | 1 | 80,00 | 80,00
Sous-total HT | | | | 2 695,00
TVA 10% | | | | 269,50
Total TTC | | | | 2 964,50
"""


def test_heuristique_extrait_les_postes():
    draft = qi.parse_draft(TABLE_TEXT, use_llm=False)
    assert [l.label for l in draft.lines] == [
        "Peinture murs et plafond",
        "Pose de parquet",
        "Forfait déplacement",
    ]


def test_heuristique_quantites_prix_et_unites():
    lines = qi.parse_draft(TABLE_TEXT, use_llm=False).lines
    assert (lines[0].quantity, lines[0].unit_price, lines[0].unit) == (50.0, 25.0, "m2")
    assert (lines[1].quantity, lines[1].unit_price, lines[1].unit) == (30.0, 45.5, "m2")
    assert (lines[2].quantity, lines[2].unit_price, lines[2].unit) == (1.0, 80.0, "flat")


def test_heuristique_ignore_les_lignes_de_synthese():
    labels = [l.label for l in qi.parse_draft(TABLE_TEXT, use_llm=False).lines]
    assert not any("total" in lbl.lower() or "tva" in lbl.lower() for lbl in labels)


def test_heuristique_meta_client_email_tva():
    draft = qi.parse_draft(TABLE_TEXT, use_llm=False)
    assert draft.client_name == "Jean Dupont"
    assert draft.client_email == "jean.dupont@example.fr"
    assert draft.vat_rate == 0.1


def test_ligne_ambigue_hors_tableau_ignoree():
    # « 3 120,00 » : 3 × 120 € ou 3 120 € ? Sans en-tête ni total, on ne devine pas.
    assert qi.parse_draft("Nettoyage fin de chantier 3 120,00", use_llm=False).lines == []


def test_heuristique_format_inline_simple_espace():
    # Sous un en-tête de tableau, la ligne à deux nombres se lit qté puis P.U.
    draft = qi.parse_draft("Désignation Qté P.U.\nNettoyage fin de chantier 3 120,00", use_llm=False)
    assert len(draft.lines) == 1
    assert draft.lines[0].quantity == 3.0
    assert draft.lines[0].unit_price == 120.0


def test_ligne_sans_prix_ecartee():
    assert qi.parse_draft("Simple commentaire sans chiffre", use_llm=False).lines == []


# ─── Endpoint /api/v1/quotes/import ────────────────────────────────────────────


def _upload(client, headers, filename, content, mime="text/plain"):
    return client.post(
        "/api/v1/quotes/import",
        files={"file": (filename, content, mime)},
        headers=headers,
    )


def test_import_txt_renvoie_un_brouillon(client):
    headers = register(client)
    r = _upload(client, headers, "devis.txt", TABLE_TEXT.encode("utf-8"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["parsed"] is True
    assert body["clientName"] == "Jean Dupont"
    assert body["vatRate"] == 0.1
    assert len(body["lines"]) == 3
    assert body["lines"][0]["unit"] == "m2"
    # camelCase attendu côté front.
    assert "unitPrice" in body["lines"][0]


def test_limites_pdf_et_docx_avant_lecture_des_contenus(monkeypatch):
    from pypdf import PdfWriter

    pdf = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.write(pdf)
    monkeypatch.setattr(qi, "MAX_PDF_PAGES", 0)
    with pytest.raises(qi.UnsupportedFile, match="PDF protégé ou trop volumineux"):
        qi.extract_text("test.pdf", pdf.getvalue())

    doc = io.BytesIO()
    with ZipFile(doc, "w") as archive:
        archive.writestr("document.xml", b"texte")
    monkeypatch.setattr(qi, "MAX_DOCX_INFLATED_BYTES", 4)
    with pytest.raises(qi.UnsupportedFile, match="Archive DOCX trop volumineuse"):
        qi.extract_text("test.docx", doc.getvalue())


def test_import_masque_les_coordonnees_avant_appel_ia(monkeypatch):
    calls = []
    def fake(**kwargs):
        calls.append(kwargs["messages"][0]["content"])
        return {"lines": [{"label": "Peinture", "unit_price": 30}]}
    monkeypatch.setattr("app.llm.client._structured_call", fake)
    draft = qi.parse_draft(TABLE_TEXT + "\nAdresse : 1 rue Exemple\nRappeler au 06 01 02 03 04")
    assert draft.client_name == "Jean Dupont" and draft.client_email == "jean.dupont@example.fr"
    assert "Peinture" in calls[0]
    for private in ("Jean Dupont", "jean.dupont@", "1 rue Exemple", "06 01"):
        assert private not in calls[0]


def test_import_docx(client):
    docx = pytest.importorskip("docx")
    headers = register(client)

    document = docx.Document()
    document.add_paragraph("Client : Marie Martin")
    table = document.add_table(rows=1, cols=4)
    table.rows[0].cells[0].text = "Désignation"
    table.rows[0].cells[1].text = "Qté"
    table.rows[0].cells[2].text = "P.U."
    table.rows[0].cells[3].text = "Total"
    row = table.add_row().cells
    row[0].text = "Isolation combles"
    row[1].text = "40"
    row[2].text = "18,00"
    row[3].text = "720,00"
    buf = io.BytesIO()
    document.save(buf)

    r = _upload(
        client, headers, "devis.docx", buf.getvalue(),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["clientName"] == "Marie Martin"
    assert len(body["lines"]) == 1
    assert body["lines"][0]["label"] == "Isolation combles"
    assert body["lines"][0]["quantity"] == 40
    assert body["lines"][0]["unitPrice"] == 18.0


def test_import_fichier_vide_rejete(client):
    headers = register(client)
    r = _upload(client, headers, "vide.txt", b"")
    assert r.status_code == 400


def test_import_texte_sans_poste_reste_ouvert(client):
    headers = register(client)
    r = _upload(client, headers, "note.txt", "Bonjour, merci pour votre demande.".encode())
    assert r.status_code == 200
    body = r.json()
    assert body["parsed"] is False
    assert body["lines"] == []


def test_import_exige_authentification(client):
    # Sans en-têtes d'authentification, l'import est refusé.
    r = client.post("/api/v1/quotes/import", files={"file": ("x.txt", b"x", "text/plain")})
    assert r.status_code in (401, 403)


def test_ia_remplit_les_champs_du_formulaire(monkeypatch):
    monkeypatch.setattr("app.llm.client._structured_call", lambda **_: {
        "client_name": "Marie Martin", "client_email": "marie@example.fr",
        "client_address": "12 rue du Test", "site_address": "4 rue du Chantier",
        "valid_until": "2027-01-31", "execution_delay": "2 semaines",
        "payment_terms": "30 jours", "discount_type": "percent", "discount_value": 5,
        "vat_rate": 0.1, "notes": "Note", "lines": [
            {"label": "Peinture", "quantity": 2, "unit_price": 40, "unit": "m2"},
        ],
    })
    draft = qi.parse_draft("Peinture | m² | 2 | 40", use_llm=True)
    assert draft.client_address == "12 rue du Test"
    assert draft.site_address == "4 rue du Chantier"
    assert draft.valid_until == "2027-01-31"
    assert draft.payment_terms == "30 jours"
    assert (draft.discount_type, draft.discount_value) == ("percent", 5)


def test_scan_pdf_envoye_comme_document_ia(monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "llm_provider", "anthropic")
    monkeypatch.setattr(settings, "anthropic_api_key", "test")
    calls = []
    def fake(**kwargs):
        calls.append(kwargs)
        return {"client_name": "Marie", "lines": [{"label": "Travaux", "quantity": 1, "unit_price": 50, "unit": "flat"}]}
    monkeypatch.setattr("app.llm.client._structured_call", fake)
    draft = qi.parse_scanned_pdf(b"%PDF-1.4 fake")
    assert draft.client_name == "Marie"
    assert calls[0]["messages"][0]["content"][0]["type"] == "document"


PDF_FLAT_TEXT = """SARL Dupont Bâtiment
12 rue des Lilas 75011 Paris
contact@dupont-bat.fr
Client : Mme Martin
Adresse du client : 5 avenue Foch 69000 Lyon
Désignation Qté Unité P.U. HT Total HT
1 Peinture murs salon 45 m2 12,50 562,50
2 Pose parquet chêne 30 m² 48,00 1 440,00
3 Main d'oeuvre 16 h 45 720,00
Total HT 2 722,50
Conditions de règlement : 30 % à la commande
Devis valable 3 mois."""


def test_texte_pdf_a_plat_postes_bien_places():
    draft = qi.parse_draft(PDF_FLAT_TEXT, use_llm=False)
    assert [(l.label, l.quantity, l.unit_price, l.unit) for l in draft.lines] == [
        ("Peinture murs salon", 45.0, 12.5, "m2"),
        ("Pose parquet chêne", 30.0, 48.0, "m2"),
        ("Main d'oeuvre", 16.0, 45.0, "hour"),
    ]
    assert draft.client_name == "Mme Martin"
    assert draft.client_email is None  # l'e-mail en tête est celui de l'artisan
    assert draft.client_address == "5 avenue Foch 69000 Lyon"


# Texte tel que pypdf le sort d'un devis généré par l'application (quote_pdf).
APP_PDF_TEXT = """Atelier Dupont
SARL — capital 5500
12 rue des Artisans, 75011 Paris
01 42 00 00 00 · contact@atelier-dupont.fr
SIRET : 123 456 789 00010
Code APE : 4334Z
TVA intracommunautaire : FR12345678901
Devis DEV-2026-0099
Émis le 15/12/2026
ADRESSÉ À
Hans Essai · hans.essai@example.com · 06 11 22 33 44 · 5 avenue Foch 69000 Lyon
DÉTAIL DES PRESTATIONS
DÉSIGNATION QTÉ UNITÉ PU HT TVA TOTAL HT
Peinture murs et plafonds salon 45 m² 12,50 € 10 % 562,50 €
Pose parquet chêne massif 30 m² 48,00 € 20 % 1 440,00 €
Main d'oeuvre 16 h 45,00 € 20 % 720,00 €
Déplacement 1 forfait 1 250,00 € 20 % 1 250,00 €
Sous-total HT 3 972,50 €
Remise (5 %) −198,63 €
Net HT 3 773,87 €
TVA 10 % 53,44 €
TVA 20 % 648,30 €
Total TTC 4 475,61 €
CONDITIONS
Lieu d'exécution des travaux : 8 chemin Vert 69100 Villeurbanne
Date de début et durée des travaux : Début mars, 3 semaines
Modalités de paiement : 30 % à la commande, solde à réception
NOTES
Prévoir accès au compteur.
Mention manuscrite « Devis reçu avant l'exécution des travaux, bon
pour accord », date et signature du client :
Devis valable jusqu'au 18/01/2027. Devis gratuit.
FORMULAIRE DE RÉTRACTATION
À l'attention de Atelier Dupont — 12 rue des Artisans, 75011 Paris, contact@atelier-dupont.fr :
Nom du client : ______________________________
Adresse du client : ______________________________
"""


def test_pdf_de_l_application_reimporte_fidelement():
    d = qi.parse_draft(APP_PDF_TEXT, use_llm=False)
    assert [(l.label, l.quantity, l.unit_price, l.unit) for l in d.lines] == [
        ("Peinture murs et plafonds salon", 45.0, 12.5, "m2"),
        ("Pose parquet chêne massif", 30.0, 48.0, "m2"),
        ("Main d'oeuvre", 16.0, 45.0, "hour"),
        ("Déplacement", 1.0, 1250.0, "flat"),
    ]
    assert (d.client_name, d.client_email) == ("Hans Essai", "hans.essai@example.com")
    assert d.client_address == "5 avenue Foch 69000 Lyon"
    assert d.site_address == "8 chemin Vert 69100 Villeurbanne"
    assert d.execution_delay == "Début mars, 3 semaines"
    assert d.payment_terms == "30 % à la commande, solde à réception"
    assert d.notes == "Prévoir accès au compteur."
    assert (d.discount_type, d.discount_value) == ("percent", 5.0)
    assert d.valid_until == "2027-01-18"


def test_franchise_tva_et_formulaire_de_retractation_ignores():
    text = APP_PDF_TEXT.replace("TVA 10 % 53,44 €\n", "").replace(
        "TVA 20 % 648,30 €\n", "TVA non applicable, art. 293 B du CGI\n")
    d = qi.parse_draft(text, use_llm=False)
    assert d.vat_rate == 0.0
    assert d.client_name == "Hans Essai"


# ─── Formats variés : ce qui est lu doit être juste, le reste reste vide ──────

FORMATS = {
"A_pu_avant_qte_bloc_client": """PLOMBERIE MARTIN SAS
3 impasse du Port 13002 Marseille
martin.plomberie@orange.fr - 04 91 00 00 00
DEVIS N° D-458 du 02/12/2026
Client :
Mme Claire Lefèvre
14 boulevard Longchamp
13001 Marseille
claire.lefevre@gmail.com
Réf. Désignation P.U. HT Qté Total HT TVA Total TTC
PL01 Remplacement chauffe-eau 200L 890,00 1 890,00 10% 979,00
PL02 Raccordement cuivre 35,00 4 140,00 10% 154,00
Total HT 1 030,00
TVA 10% 103,00
Total TTC 1 133,00
Délai de réalisation : 2 semaines après acceptation""",
"B_lots_numerotes_sous_lignes": """ENTREPRISE GÉNÉRALE BTP
Devis 2026/117
À l'attention de M. Karim Benali
LOT 1 - DÉMOLITION
1.1 Dépose cloisons plâtre 18,00 m² 22,00 396,00
Comprend évacuation des gravats en déchetterie
1.2 Dépose sanitaires 1,00 ens 180,00 180,00
LOT 2 - ÉLECTRICITÉ
2.1 Prise 16A encastrée 12 u 38,50 462,00
2.2 Tableau électrique 1 ens 1 150,00 1 150,00
Total HT 2 188,00
TVA 20 % 437,60
Net à payer 2 625,60""",
"C_tva_multiples": """Désignation Qté P.U.
Isolation 40 25,00
Menuiserie 2 600,00
TVA 5,5 % 55,00
TVA 20 % 240,00""",
"D_signe_x": """Fourniture radiateur acier 2 x 350,00 € = 700,00 €
Pose radiateur 2 x 90,00 € = 180,00 €
Total 880,00 €""",
"E_sans_client_email_emetteur": """Menuiserie Bois & Co
contact@boisco.fr
Fenêtre PVC double vitrage 3 420,00 1 260,00
TVA 7 %""",
"F_bruit_sans_poste": """SARL Toitures du Sud au capital de 10 000 €
RCS Toulouse 812 345 678
Garantie décennale n° 45 789
Le 12 janvier 2027
Page 1 / 2
Acompte de 30 % soit 1 200,00 €""",
"G_tableau_tabulations": "Désignation\tUnité\tQuantité\tPrix unitaire\tMontant\nCarrelage grès 60x60\tm²\t25\t40,00\t1 000,00\nPlinthes\tml\t32\t8,50\t272,00\nTotal\t\t\t\t1 272,00",
}


def _lines(name):
    return [(l.label, l.quantity, l.unit_price, l.unit) for l in qi.parse_draft(FORMATS[name], use_llm=False).lines]


def test_format_pu_avant_qte_et_bloc_client_multiligne():
    d = qi.parse_draft(FORMATS["A_pu_avant_qte_bloc_client"], use_llm=False)
    assert _lines("A_pu_avant_qte_bloc_client") == [
        ("Remplacement chauffe-eau 200L", 1.0, 890.0, "unit"),
        ("Raccordement cuivre", 4.0, 35.0, "unit"),
    ]
    assert d.client_name == "Mme Claire Lefèvre"
    assert d.client_email == "claire.lefevre@gmail.com"
    assert d.client_address == "14 boulevard Longchamp, 13001 Marseille"
    assert d.vat_rate == 0.1


def test_format_lots_numerotes():
    assert _lines("B_lots_numerotes_sous_lignes") == [
        ("Dépose cloisons plâtre", 18.0, 22.0, "m2"),
        ("Dépose sanitaires", 1.0, 180.0, "unit"),
        ("Prise 16A encastrée", 12.0, 38.5, "unit"),
        ("Tableau électrique", 1.0, 1150.0, "unit"),
    ]


def test_tva_ambigue_ou_illegale_laissee_vide():
    assert qi.parse_draft(FORMATS["C_tva_multiples"], use_llm=False).vat_rate is None
    assert qi.parse_draft(FORMATS["E_sans_client_email_emetteur"], use_llm=False).vat_rate is None


def test_format_signe_multiplie_et_tabulations():
    assert _lines("D_signe_x") == [
        ("Fourniture radiateur acier", 2.0, 350.0, "unit"), ("Pose radiateur", 2.0, 90.0, "unit"),
    ]
    assert _lines("G_tableau_tabulations") == [
        ("Carrelage grès 60x60", 25.0, 40.0, "m2"), ("Plinthes", 32.0, 8.5, "ml"),
    ]


def test_sans_client_identifie_rien_n_est_devine():
    d = qi.parse_draft(FORMATS["E_sans_client_email_emetteur"], use_llm=False)
    assert (d.client_name, d.client_email) == ("", None)


def test_mentions_legales_jamais_prises_pour_des_postes():
    assert qi.parse_draft(FORMATS["F_bruit_sans_poste"], use_llm=False).lines == []


def test_adresse_a_nom_seul_sans_email():
    text = APP_PDF_TEXT.replace(
        "Hans Essai · hans.essai@example.com · 06 11 22 33 44 · 5 avenue Foch 69000 Lyon",
        "Cabinet Dentaire Léa",
    )
    d = qi.parse_draft(text, use_llm=False)
    assert (d.client_name, d.client_email, d.client_address) == ("Cabinet Dentaire Léa", None, None)
