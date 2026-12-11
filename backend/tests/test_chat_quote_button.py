from app.api.v1.chat import _ensure_quote_button
from app.llm.prompts import INFO_BUTTON, QUOTE_BUTTON, build_system_prompt


def test_bouton_ajoute_si_l_ia_l_oublie():
    answer = f"Cliquez sur « {QUOTE_BUTTON} » pour transmettre votre demande."
    assert _ensure_quote_button(answer, []) == [QUOTE_BUTTON, INFO_BUTTON]


def test_bouton_jamais_repropose_apres_envoi():
    answer = f"Cliquez sur « {QUOTE_BUTTON} »."
    buttons = [QUOTE_BUTTON, INFO_BUTTON, "Autre question"]
    assert _ensure_quote_button(answer, buttons, request_sent=True) == ["Autre question"]


def test_prompt_signale_la_demande_transmise():
    assert "DÉJÀ été transmise" in build_system_prompt("X", [], [], None, request_sent=True)
    assert "DÉJÀ été transmise" not in build_system_prompt("X", [], [], None)
