"""Moteur d'arbre de qualification (format brouillon)."""

from decimal import Decimal

import pytest

from app.services.conversation_flow import (
    FlowError,
    FlowState,
    TreeError,
    answer_choice,
    answer_input,
    current_node,
    load_tree,
    match_option,
    start,
)

RAW = {
    "version": 1,
    "start": "type",
    "nodes": {
        "type": {
            "type": "choice",
            "prompt": "Quels travaux ?",
            "options": [
                {"id": "int", "label": "Intérieur", "next": "surface",
                 "set": {"service_slug": "peinture-interieure"}, "tax_rate": "10"},
                {"id": "ext", "label": "Façade", "next": "surface",
                 "set": {"service_slug": "ravalement"}},
            ],
        },
        "surface": {"type": "input", "prompt": "m² ?", "field": "surface_m2",
                    "kind": "number", "next": "cp"},
        "cp": {"type": "input", "prompt": "CP ?", "field": "postal_code",
               "kind": "postal_code", "next": "fin"},
        "fin": {"type": "end", "prompt": "Merci"},
    },
}


@pytest.fixture
def tree():
    return load_tree(RAW)


def test_parcours_complet(tree):
    s = start(tree)
    assert current_node(tree, s).id == "type"
    s = answer_choice(tree, s, "int")
    s = answer_input(tree, s, "42,5")
    s = answer_input(tree, s, "75011")
    assert s.complete
    assert current_node(tree, s).prompt == "Merci"
    assert s.answers == {
        "type": "int",
        "service_slug": "peinture-interieure",
        "surface_m2": "42.5",
        "postal_code": "75011",
    }
    assert s.tax_rate == Decimal(10)


def test_option_sans_taux_laisse_none(tree):
    s = answer_choice(tree, start(tree), "ext")
    assert s.tax_rate is None


def test_option_forgee_refusee(tree):
    with pytest.raises(FlowError):
        answer_choice(tree, start(tree), "toiture")


def test_mauvais_type_de_reponse(tree):
    with pytest.raises(FlowError):
        answer_input(tree, start(tree), "12")


@pytest.mark.parametrize("value", ["", "abc", "-3", "0", "NaN"])
def test_nombre_invalide(tree, value):
    s = answer_choice(tree, start(tree), "int")
    with pytest.raises(FlowError):
        answer_input(tree, s, value)


@pytest.mark.parametrize("value", ["7501", "750111", "75 011", "ABCDE"])
def test_code_postal_invalide(tree, value):
    s = answer_input(tree, answer_choice(tree, start(tree), "int"), "10")
    with pytest.raises(FlowError):
        answer_input(tree, s, value)


def test_reponse_apres_fin_refusee(tree):
    s = FlowState(node_id="fin", answers={}, complete=True)
    with pytest.raises(FlowError):
        answer_choice(tree, s, "int")


def test_noeud_courant_inconnu(tree):
    with pytest.raises(FlowError):
        answer_choice(tree, FlowState(node_id="fantome", answers={}), "int")


def test_aller_retour_json(tree):
    s = answer_choice(tree, start(tree), "int")
    restored = FlowState.from_json(s.to_json())
    assert restored == s
    assert answer_input(tree, restored, "10").node_id == "cp"


def _with(**changes):
    raw = {**RAW, "nodes": {k: dict(v) for k, v in RAW["nodes"].items()}}
    raw.update(changes)
    return raw


def test_arbre_version_inconnue():
    with pytest.raises(TreeError):
        load_tree(_with(version=2))


def test_arbre_depart_inconnu():
    with pytest.raises(TreeError):
        load_tree(_with(start="nope"))


def test_arbre_cible_inconnue():
    raw = _with()
    raw["nodes"]["surface"]["next"] = "nope"
    with pytest.raises(TreeError):
        load_tree(raw)


def test_arbre_cycle():
    raw = _with()
    raw["nodes"]["cp"]["next"] = "surface"
    with pytest.raises(TreeError):
        load_tree(raw)


def test_arbre_taux_invalide():
    raw = _with()
    raw["nodes"]["type"] = {**raw["nodes"]["type"], "options": [
        {"id": "a", "label": "A", "next": "fin", "tax_rate": "dix"}]}
    with pytest.raises(TreeError):
        load_tree(raw)


def test_match_option_par_libelle_ou_id(tree):
    node = current_node(tree, start(tree))
    assert match_option(node, "  façade ").id == "ext"
    assert match_option(node, "INT").id == "int"
    assert match_option(node, "toiture") is None
