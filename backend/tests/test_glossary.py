"""Lexiques métier injectés dans les prompts du chat."""

from app.llm.glossary import GLOSSARIES, glossary_for
from app.llm.prompts import build_extraction_prompt, build_system_prompt
from app.services.company_setup import METIERS


def test_un_lexique_par_metier():
    assert set(GLOSSARIES) == set(METIERS)
    for entries in GLOSSARIES.values():
        assert all(term and definition for term, definition in entries)
        # Le lexique ne doit jamais apporter de prix au modèle.
        assert not any("€" in d for _, d in entries)


def test_lexique_selon_les_metiers_de_l_entreprise():
    texte = glossary_for(["electricite", "peinture"])
    assert "différentiel" in texte and "ragréage" in texte
    assert "oscillo-battant" not in texte
    assert glossary_for(["inconnu"]) == ""
    assert glossary_for([]) == ""


def test_lexique_dans_le_prompt_du_chat():
    avec = build_system_prompt("Alu Pro", [], [], None, glossary=glossary_for(["menuiserie"]))
    sans = build_system_prompt("Alu Pro", [], [], None)
    assert "LEXIQUE DU MÉTIER" in avec and "galandage" in avec
    assert "LEXIQUE DU MÉTIER" not in sans


def test_lexique_dans_le_prompt_d_extraction():
    prompt = build_extraction_prompt("Alu Pro", [], [], glossary_for(["menuiserie"]))
    assert "dépose totale" in prompt
