"""Chat public piloté par l'arbre de qualification (config du widget)."""

import uuid
from decimal import Decimal

from sqlalchemy import select

from tests.conftest import chat_proof

from app.llm import client as llm_client
from app.llm import extractor
from app.llm.schemas import (
    ChatResponse,
    ExtractedCustomer,
    ExtractedLineItem,
    ExtractionResult,
)
from app.models import Conversation, WidgetSettings
from tests.test_chat_pilote import _seed, env  # noqa: F401

TREE = {
    "version": 1,
    "start": "type",
    "nodes": {
        "type": {
            "type": "choice",
            "prompt": "Quels travaux ?",
            "options": [
                {"id": "int", "label": "Intérieur", "next": "cp",
                 "set": {"service_slug": "peinture"}, "tax_rate": "10"},
                {"id": "ext", "label": "Façade", "next": "cp"},
            ],
        },
        "cp": {"type": "input", "prompt": "Code postal ?", "field": "postal_code",
               "kind": "postal_code", "next": "fin"},
        "fin": {"type": "end", "prompt": "Merci !"},
    },
}


# Extraction LLM simulée : volontairement SANS service ni code postal (l'arbre les fournit).
def _fake_extract(item_id, quantity, **fields):
    def fake(**kwargs):
        return ExtractionResult(
            **fields,
            customer=ExtractedCustomer(
                first_name="Alice", last_name="Martin",
                email="alice@example.fr", phone="0601020304",
            ),
            items=[ExtractedLineItem(price_item_id=str(item_id), quantity=quantity)],
        )

    return fake


def _with_tree(TestingSession, company_id, tree=TREE):
    s = TestingSession()
    s.add(WidgetSettings(company_id=company_id, config={"qualification_tree": tree}))
    s.commit()
    s.close()


def _no_llm(monkeypatch):
    def boom(**kwargs):
        raise AssertionError("le LLM ne doit pas être appelé pendant l'arbre")

    monkeypatch.setattr(llm_client, "generate_reply", boom)


def _say(client, public_id, sid, message):
    resp = client.post(
        "/api/v1/chat/message",
        json={"company_public_id": public_id, "message": message, "session_uid": sid, "session_token": chat_proof(public_id, sid)},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _state(TestingSession, sid):
    s = TestingSession()
    conv = s.scalar(select(Conversation).where(Conversation.session_uid == sid))
    s.close()
    return conv.flow_state


def test_parcours_arbre_puis_devis_avec_tva_de_l_arbre(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, item_id, company_id = _seed(TestingSession, vat_rate=Decimal("0.200"))
    _with_tree(TestingSession, company_id)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())

    first = _say(client, public_id, sid, "Bonjour")
    assert first["answer"] == "Quels travaux ?"
    assert first["buttons"] == ["Intérieur", "Façade"]

    assert _say(client, public_id, sid, "Intérieur")["answer"] == "Code postal ?"
    assert _say(client, public_id, sid, "75016")["answer"] == "Merci !"
    state = _state(TestingSession, sid)
    assert state["complete"] is True
    assert state["answers"]["postal_code"] == "75016"

    monkeypatch.setattr(extractor, "extract", _fake_extract(item_id, 20))
    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": public_id, "message": "ok", "session_uid": sid, "session_token": chat_proof(public_id, sid)},
    )
    body = resp.json()
    assert body["outcome"] == "quote", body
    # Taux de l'arbre (10 %) au lieu du défaut entreprise (20 %)
    assert body["quote"]["tax_rate"] == 10.0


def test_texte_libre_sur_choix_repose_la_question(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, _item, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())

    _say(client, public_id, sid, "Bonjour")
    reply = _say(client, public_id, sid, "je veux refaire ma toiture")
    assert "Quels travaux ?" in reply["answer"]
    assert reply["buttons"] == ["Intérieur", "Façade"]
    assert _state(TestingSession, sid)["node_id"] == "type"


def test_code_postal_invalide_ne_fait_pas_avancer(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, _item, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())

    _say(client, public_id, sid, "Bonjour")
    _say(client, public_id, sid, "Façade")
    reply = _say(client, public_id, sid, "Paris")
    assert reply["answer"].endswith("Code postal ?")
    assert _state(TestingSession, sid)["node_id"] == "cp"


def test_reessai_meme_message_ne_rejoue_pas(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, _item, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())

    _say(client, public_id, sid, "Bonjour")
    _say(client, public_id, sid, "Intérieur")
    # Coupure : le tour « 75016 » a été enregistré mais la réponse jamais envoyée.
    s = TestingSession()
    conv = s.scalar(select(Conversation).where(Conversation.session_uid == sid))
    conv.transcript = [*conv.transcript, {"role": "user", "content": "75016"}]
    s.commit()
    s.close()
    # Le réessai applique la réponse une seule fois, sans dupliquer le tour.
    assert _say(client, public_id, sid, "75016")["answer"] == "Merci !"
    assert _state(TestingSession, sid)["complete"] is True
    s = TestingSession()
    conv = s.scalar(select(Conversation).where(Conversation.session_uid == sid))
    assert [t["content"] for t in conv.transcript].count("75016") == 1
    s.close()


def test_apres_l_arbre_le_llm_reprend(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, _item, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())
    for msg in ("Bonjour", "Façade", "75016"):
        _say(client, public_id, sid, msg)

    monkeypatch.setattr(
        llm_client, "generate_reply", lambda **kw: ChatResponse(answer="Réponse LLM")
    )
    assert _say(client, public_id, sid, "Et les délais ?")["answer"] == "Réponse LLM"


def test_arbre_invalide_repli_llm(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, _item, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id, tree={"version": 1, "start": "x", "nodes": {}})
    monkeypatch.setattr(
        llm_client, "generate_reply", lambda **kw: ChatResponse(answer="Réponse LLM")
    )
    assert _say(client, public_id, str(uuid.uuid4()), "Je veux refaire ma terrasse")["answer"] == "Réponse LLM"


def test_sans_arbre_comportement_inchange(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, item_id, _company_id = _seed(TestingSession)
    monkeypatch.setattr(
        llm_client, "generate_reply", lambda **kw: ChatResponse(answer="Réponse LLM")
    )
    sid = str(uuid.uuid4())
    assert _say(client, public_id, sid, "Je veux refaire ma terrasse")["answer"] == "Réponse LLM"
    assert _state(TestingSession, sid) is None

    monkeypatch.setattr(
        extractor, "extract",
        _fake_extract(item_id, 20, service_slug="peinture", postal_code="75016"),
    )
    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": public_id, "message": "ok", "session_uid": sid, "session_token": chat_proof(public_id, sid)},
    )
    assert resp.json()["quote"]["tax_rate"] == 20.0


TREE_SURFACE = {
    "version": 1,
    "start": "type",
    "nodes": {
        "type": {
            "type": "choice",
            "prompt": "Quels travaux ?",
            "options": [
                {"id": "int", "label": "Intérieur", "next": "surface",
                 "set": {"service_slug": "peinture"}},
            ],
        },
        "surface": {"type": "input", "prompt": "Surface en m² ?", "field": "surface_m2",
                    "kind": "number", "next": "cp"},
        "cp": {"type": "input", "prompt": "Code postal ?", "field": "postal_code",
               "kind": "postal_code", "next": "fin"},
        "fin": {"type": "end", "prompt": "Merci !"},
    },
}


def test_surface_de_l_arbre_prime_sur_la_quantite_llm(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, item_id, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id, TREE_SURFACE)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())

    _say(client, public_id, sid, "Bonjour")
    _say(client, public_id, sid, "Intérieur")
    assert _say(client, public_id, sid, "42,5")["answer"] == "Code postal ?"
    assert _say(client, public_id, sid, "75016")["answer"] == "Merci !"

    # Le LLM se trompe de quantité (20) : la surface saisie (42,5 m²) doit gagner.
    monkeypatch.setattr(extractor, "extract", _fake_extract(item_id, 20))
    resp = client.post(
        "/api/v1/chat/quote",
        json={"company_public_id": public_id, "message": "ok", "session_uid": sid, "session_token": chat_proof(public_id, sid)},
    )
    body = resp.json()
    assert body["outcome"] == "quote", body
    assert [float(line["quantity"]) for line in body["quote"]["lines"]] == [42.5]


def test_reessai_apres_reponse_perdue_n_avance_pas_deux_fois(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    public_id, _item, company_id = _seed(TestingSession)
    _with_tree(TestingSession, company_id, TREE_SURFACE)
    _no_llm(monkeypatch)
    sid = str(uuid.uuid4())

    _say(client, public_id, sid, "Bonjour")
    first = _say(client, public_id, sid, "Intérieur")
    assert first["answer"] == "Surface en m² ?"
    # La réponse a été enregistrée mais perdue : le client renvoie le même message.
    again = _say(client, public_id, sid, "Intérieur")
    assert again == first
    state = _state(TestingSession, sid)
    assert state["node_id"] == "surface"
    s = TestingSession()
    conv = s.scalar(select(Conversation).where(Conversation.session_uid == sid))
    assert [t["content"] for t in conv.transcript].count("Intérieur") == 1
    s.close()

    # Le parcours continue normalement ensuite.
    assert _say(client, public_id, sid, "30")["answer"] == "Code postal ?"
