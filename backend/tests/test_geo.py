from app.api.v1.chat import _postal_from_city
from app.llm.schemas import ExtractionResult
from app.services.geo import covered_communes, distance_km, postal_code_for_city, postal_in_circles

PARIS = (48.8566, 2.3522)


def test_distance_paris_lyon():
    assert 380 < distance_km(*PARIS, 45.764, 4.8357) < 400


def test_postal_in_circle():
    assert postal_in_circles("75011", [(*PARIS, 10)])
    assert postal_in_circles("92100", [(*PARIS, 15)])  # Boulogne
    assert not postal_in_circles("69001", [(*PARIS, 50)])  # Lyon
    assert not postal_in_circles("99999", [(*PARIS, 1000)])
    assert not postal_in_circles(None, [(*PARIS, 10)])


def test_ville_vers_code_postal():
    assert postal_code_for_city("Paris").startswith("75")
    assert postal_code_for_city("saint-etienne").startswith("42")
    assert postal_code_for_city("St Étienne").startswith("42")
    assert postal_code_for_city("Nimportouville") is None


def test_client_dit_paris_dans_le_chat():
    ex = ExtractionResult(city="Paris")
    _postal_from_city(ex)
    assert postal_in_circles(ex.postal_code, [(*PARIS, 20)])
    assert not postal_in_circles(ex.postal_code, [(45.76, 4.84, 50)])  # cercle sur Lyon


def test_couverture_cercle():
    names = {c.name for c in covered_communes([(*PARIS, 10)])}
    assert {"Paris", "Montreuil", "Boulogne-Billancourt"} <= names
    assert "Versailles" not in names  # ~17 km


def test_zones_saisies():
    from app.services.geo import postal_in_areas, search_areas

    assert postal_in_areas("75011", [("commune", "75056")])  # Paris
    assert postal_in_areas("69003", [("departement", "69")])
    assert not postal_in_areas("13001", [("departement", "69")])
    assert postal_in_areas("29200", [("pays", "FR")])
    assert search_areas("lyon")[0]["label"] == "Lyon (69)"
    assert any(s["type"] == "departement" and s["code"] == "69" for s in search_areas("rhône"))
    assert search_areas("France")[0]["type"] == "pays"
    assert search_areas("75011")[0] == {"type": "postal", "code": "75011", "label": "Code postal 75011"}


def test_chat_ville_dans_departement_saisi():
    from app.api.v1.chat import _served_codes
    from app.models import ServiceZone

    zones = [ServiceZone(area_type="departement", area_code="69")]
    assert "69100" in _served_codes(zones, "69100")
    assert "75011" not in _served_codes(zones, "75011")


def test_zone_region():
    from app.services.geo import area_label, postal_in_areas, search_areas

    assert area_label("region", "11") == "Île-de-France"
    assert area_label("region", "99") is None
    assert postal_in_areas("92100", [("region", "11")])
    assert not postal_in_areas("69001", [("region", "11")])
    assert search_areas("ile-de")[0] == {"type": "region", "code": "11", "label": "Île-de-France"}
