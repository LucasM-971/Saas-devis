from datetime import datetime

from app.models import Lead, Quote
from tests.test_isolation_entreprises import _two_companies


def test_pages_filtrees_et_cloisonnees(client, db_sessionmaker):
    a, b = _two_companies(client)
    company_id = client.get("/api/v1/companies/current", headers=a).json()["id"]
    with db_sessionmaker.begin() as db:
        for i in range(13):
            quote = Quote(company_id=company_id, reference=f"P-{i}", customer_first_name=f"Client {i}",
                          total=12, status="accepted" if i == 12 else "sent", created_at=datetime(2026, 1, 1))
            db.add(quote)
            db.flush()
            db.add(Lead(company_id=company_id, first_name=f"Client {i}", email=None,
                        created_at=quote.created_at, quote_id=quote.id if i == 12 else None))
        latest = str(quote.id)

    def page(kind, headers=a, **params):
        response = client.get(f"/api/v1/{kind}/page", headers=headers, params=params)
        assert response.status_code == 200, response.text
        return response.json()

    for kind in ("quotes", "leads"):
        first = page(kind)
        second = page(kind, page=2)
        assert first["total"] == 13 and len(first["items"]) == 10
        assert second["page"] == 2 and len(second["items"]) == 3
        assert len({x["id"] for x in first["items"] + second["items"]}) == 13
        assert page(kind, page=3) == second
        assert page(kind, search="client 0")["total"] == 1
        assert page(kind, search="%")["total"] == 0
        assert page(kind, b)["total"] == 0
        assert client.get(f"/api/v1/{kind}/page?page=0", headers=a).status_code == 422
    sent = page("quotes", statuses="envoye,pret")
    assert sent["counts"]["accepte"] == 1 and sent["total"] == 12
    assert sent["amount"] == sent["outstanding"] == 144 and sent["clients"] == 12
    converted = page("leads", state="convertis")
    assert converted["stats"]["aTraiter"] == 12 and converted["total"] == 1
    assert converted["items"][0]["quoteId"] == latest
    assert client.get(f"/api/v1/quotes/{latest}", headers=a).json()["reference"] == "P-12"
    assert client.get(f"/api/v1/quotes/{latest}", headers=b).status_code == 404
    assert client.get("/api/v1/quotes/page?statuses=inconnu", headers=a).status_code == 422
