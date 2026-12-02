"""Les erreurs exposées ne contiennent qu'un code, jamais de texte lisible."""

from app.core.errors import CATALOG, code_for


def test_codes_uniques():
    codes = [c for _, c in CATALOG]
    assert len(codes) == len(set(codes))


def test_message_dynamique_reconnu_par_prefixe():
    assert code_for(403, "Quota atteint (10 devis/mois en plan gratuit).") == 12001
    assert code_for(422, "Code postal invalide : « 7500 »") == 20003


def test_message_inconnu_repli_par_statut():
    assert code_for(503, "ANTHROPIC_API_KEY non configurée") == 40503
    assert code_for(400, "Unité inconnue : xyz") == 90400


def test_404_renvoie_un_code_sans_texte(client):
    r = client.get("/api/v1/route-inexistante")
    assert r.status_code == 404
    assert r.json() == {"code": 90404}


def test_401_renvoie_un_code_sans_texte(client):
    r = client.get("/api/v1/auth/me")
    assert r.status_code == 401
    assert r.json() == {"code": 10001}


def test_422_ne_renvoie_pas_le_detail_pydantic(client):
    r = client.post("/api/v1/auth/login", json={"email": "pas-un-email"})
    assert r.status_code == 422
    assert r.json() == {"code": 90422}
