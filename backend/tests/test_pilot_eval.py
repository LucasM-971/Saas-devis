"""Parcours synthétiques du pilote peinture. Extraction simulée, API et SQL réels."""
from copy import deepcopy
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.llm import extractor
from app.models import Quote, Service
from tests.conftest import chat_proof
from tests.test_chat_flow_api import (
    TREE_SURFACE,
    _fake_extract,
    _no_llm,
    _say,
    _with_tree,
)
from tests.test_chat_pilote import _seed, env  # noqa: F401


@pytest.mark.eval
@pytest.mark.parametrize("surface,cp,rate,exempt,expected_vat,expected_total", [
    ("20", "75016", None, False, 20, "1080"),
    ("42,5", "75016", None, False, 20, "2295"),
    ("12", "75016", "10", False, 10, "594"),
    ("20", "75016", "5.5", False, 5.5, "949.50"),
    ("12", "75016", "10", True, 0, "540"),
    ("10", "75016", None, True, 0, "450"),
    ("1", "75016", "20", False, 20, "54"),
    ("200", "75016", "10", False, 10, "9900"),
    ("20", "69001", None, False, None, None),
    ("25", "33000", "10", True, None, None),
])
def test_pilote_peinture(env, monkeypatch, surface, cp, rate, exempt, expected_vat, expected_total):  # noqa: F811
    sessions, client = env
    public, item, company = _seed(sessions, vat_rate=Decimal("0.200"), vat_exempt=exempt)
    tree = deepcopy(TREE_SURFACE)
    if rate:
        tree["nodes"]["type"]["options"][0]["tax_rate"] = rate
    _with_tree(sessions, company, tree)
    _no_llm(monkeypatch)
    sid = str(uuid4())
    for message in ("Bonjour", "Intérieur", surface, cp):
        _say(client, public, sid, message)
    # La surface et la prestation renseignées dans l'arbre priment.
    monkeypatch.setattr(extractor, "extract", _fake_extract(item, 99))
    response = client.post("/api/v1/chat/quote", json={
        "company_public_id": public, "session_uid": sid,
        "session_token": chat_proof(public, sid), "message": "Valider",
    })
    assert response.status_code == 200, response.text
    result = response.json()
    with sessions() as db:
        quotes = db.scalars(select(Quote).where(Quote.company_id == company)).all()
        if expected_total is None:
            assert result["outcome"] == "lead" and result["lead_reason"] == "out_of_zone"
            assert not quotes
            return
        assert result["outcome"] == "quote"
        quote, = quotes
        assert db.get(Service, quote.service_id).slug == "peinture"
        assert [line.quantity for line in quote.lines] == [Decimal(surface.replace(",", "."))]
        assert quote.tax_rate == expected_vat
        assert quote.total == Decimal(expected_total)
