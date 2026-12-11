from app.llm.canned import canned_reply
from app.llm.schemas import QAItem

QAS = [QAItem(question="Quels sont vos horaires ?", answer="Du lundi au vendredi, 8h-18h.")]


def r(msg, sent=False):
    return canned_reply(msg, request_sent=sent, company_name="Acme", qas=QAS)


def test_faq_exacte():
    assert r("quels sont vos HORAIRES") == "Du lundi au vendredi, 8h-18h."


def test_merci_apres_envoi():
    assert "Acme" in r("Merci beaucoup !", sent=True)


def test_suivi_apres_envoi():
    assert "transmise" in r("Quand vais-je recevoir le devis ?", sent=True)


def test_suivi_avant_envoi_part_au_llm():
    assert r("Quand pouvez-vous intervenir ?") is None


def test_oui_seul_part_au_llm():
    assert r("oui") is None
    assert r("ok", sent=True) is None


def test_salutation():
    assert r("Bonjour") is not None


def test_vraie_question_part_au_llm():
    assert r("Merci, et pour une terrasse de 30 m2 ?", sent=True) is None


def z(msg, zones=("Lyon", "Villeurbanne"), qas=QAS):
    return canned_reply(msg, request_sent=False, company_name="Acme", qas=qas, zone_labels=list(zones))


def test_horaires_reformule():
    assert z("Vous êtes ouverts quand ?") == "Du lundi au vendredi, 8h-18h."


def test_horaires_sans_faq_part_au_llm():
    assert z("Quels horaires ?", qas=[]) is None


def test_zone():
    rep = z("Quelle est votre zone d'intervention ?")
    assert "Lyon" in rep and "Villeurbanne" in rep


def test_zone_avec_code_postal_part_au_llm():
    assert z("Vous intervenez à 69003 ?") is None


def test_zone_sans_zones_part_au_llm():
    assert z("Quelle est votre zone ?", zones=()) is None
