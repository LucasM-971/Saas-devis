import pytest
from cryptography.fernet import Fernet

from app.api.v1 import assistant
from app.config import settings
from app.models import AssistantThread, AssistantTurn, Company, Membership, Quote
from tests.conftest import register


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setattr(settings, "anthropic_api_key", "")


def pro(client, db_sessionmaker):
    headers = register(client)
    with db_sessionmaker() as db:
        db.query(Company).one().plan = "pro"
        db.commit()
    return headers


def test_reminders_scoped(client, db_sessionmaker, monkeypatch):
    headers = pro(client, db_sessionmaker)
    with db_sessionmaker() as db:
        company = db.query(Company).first()
        other = Company(
            name="Autre", slug="autre", public_id="00000000-0000-0000-0000-000000000001"
        )
        db.add(other)
        db.flush()
        for owner in [company, other]:
            db.add(
                Quote(company_id=owner.id, status="sent", reference="TEST", total=120)
            )
        db.commit()

    response = client.post(
        "/api/v1/assistant", headers=headers, json={"message": "Prépare mes relances"}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 1
    assert data["total"] == 120
    assert "TEST" in data["rows"][0]["draft"]


def test_local_filters():
    assert assistant.local("Quels devis de plus de 3 000 € TTC ?").minimum == 3000
    assert assistant.local("Total des devis acceptés").status == "accepted"
    query = assistant.local("Prépare les relances après 10 jours")
    assert query.reminder and query.days == 10 and query.status == "sent"


BASE = "/api/v1/assistant"


def analysis(metric, **kwargs):
    return {
        "metric": metric,
        "group": "none",
        "operation": "sum",
        "period": "all",
        "continuation": False,
        "status": "all",
        "answer": "",
        "draft": "",
        **kwargs,
    }


def test_personal_history(client, db_sessionmaker, monkeypatch):
    headers = pro(client, db_sessionmaker)
    monkeypatch.setattr(
        settings, "assistant_encryption_key", Fernet.generate_key().decode()
    )
    with db_sessionmaker() as db:
        company = db.query(Company).first()
        for i, (state, amount) in enumerate(
            [("accepted", 4000), ("accepted", 100), ("sent", 5000)]
        ):
            db.add(
                Quote(
                    company_id=company.id,
                    status=state,
                    reference=f"DEV-{i}",
                    total=amount,
                )
            )
        db.commit()

    def forbidden(*args, **kwargs):
        raise AssertionError("Aucun appel réseau fournisseur autorisé")

    monkeypatch.setattr("app.llm.client._structured_call", forbidden)
    monkeypatch.setattr("httpx.HTTPTransport.handle_request", forbidden)

    def ask(message, thread=None):
        response = client.post(
            BASE, headers=headers, json={"message": message, "threadId": thread}
        )
        assert response.status_code == 200, response.text
        assert "no-store" in response.headers["cache-control"]
        return response.json()

    message = "Devis acceptés d'essai test@example.fr 06 00 00 00 00"
    first = ask(message)
    assert first["count"] == 2
    tid = first["thread"]["id"]
    url = f"{BASE}/threads/{tid}"
    assert ask("Et ceux de plus de 3 000 € ?", tid)["total"] == 4000
    assert ask("Et ceux de plus de 3 000 € ?")["total"] == 9000
    assert ask("Et les envoyés ?", tid)["total"] == 5000
    assert ask("Relance le premier", tid)["rows"][0]["draft"]
    with db_sessionmaker() as db:
        assert db.get(AssistantThread, int(tid)).title.startswith("chat1:")
        assert all("test@example.fr" not in t.payload for t in db.query(AssistantTurn))
    assert (
        client.patch(url, headers=headers, json={"title": "enc1: suivi"}).status_code
        == 200
    )
    view = client.get(url, headers=headers).json()
    assert view["title"] == "enc1: suivi"
    assert len(view["turns"]) == 4
    assert view["turns"][0]["message"] == message
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(url, headers=headers).status_code == 404
    with db_sessionmaker() as db:
        assert not db.query(AssistantTurn).filter_by(thread_id=int(tid)).count()


def test_history_is_private_even_within_company(client, db_sessionmaker):
    a = pro(client, db_sessionmaker)
    tid = client.post(BASE, headers=a, json={"message": "Mes devis"}).json()["thread"][
        "id"
    ]
    b = register(client, email="autre@example.fr", company_name="Autre")
    with db_sessionmaker() as db:
        first, second = db.query(Membership).order_by(Membership.id).all()
        second.company_id = first.company_id
        db.commit()
    url = f"{BASE}/threads/{tid}"
    assert client.get(BASE + "/threads", headers=b).json() == []
    assert client.get(url, headers=b).status_code == 404
    assert client.delete(url, headers=b).status_code == 404
    assert client.patch(url, headers=b, json={"title": "Test"}).status_code == 404
    assert (
        client.post(
            BASE, headers=b, json={"threadId": tid, "message": "Mes devis"}
        ).status_code
        == 404
    )


def test_pro_only(client, db_sessionmaker, monkeypatch):
    headers = register(client)
    url = BASE + "/threads"
    for plan in ("gratuit", "essentiel", "pro"):
        with db_sessionmaker() as db:
            c = db.query(Company).one()
            c.plan = plan
            c.trial_ends_at = None
            db.commit()
        if plan == "pro":
            monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_example")
            monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_test")
        assert client.get(url, headers=headers).status_code == 403
        assert client.get(url + "/1", headers=headers).status_code == 403
        assert (
            client.patch(
                url + "/1", headers=headers, json={"title": "Test"}
            ).status_code
            == 403
        )
        assert client.delete(url + "/1", headers=headers).status_code == 403
        assert (
            client.post(
                BASE, headers=headers, json={"message": "Mes devis"}
            ).status_code
            == 403
        )
    with db_sessionmaker() as db:
        c = db.query(Company).one()
        c.stripe_subscription_id = "sub_test"
        c.subscription_status = "active"
        db.commit()
    assert client.get(url, headers=headers).status_code == 200
    assert client.get("/api/v1/billing/plan", headers=headers).json()["features"][
        "internal_assistant"
    ]


def test_pro_en_essai_a_l_assistant(client, db_sessionmaker, monkeypatch):
    from datetime import datetime, timedelta

    headers = register(client)
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_example")
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_test")
    with db_sessionmaker() as db:
        c = db.query(Company).one()
        c.plan = "pro"
        c.stripe_subscription_id = None
        c.subscription_status = None
        c.trial_ends_at = datetime.utcnow() + timedelta(days=3)
        db.commit()
    assert client.get(BASE + "/threads", headers=headers).status_code == 200


def test_haiku_only_gets_placeholders(client, db_sessionmaker, monkeypatch):
    headers = pro(client, db_sessionmaker)
    with db_sessionmaker() as db:
        owner = db.query(Company).one()
        db.add(
            Quote(
                company_id=owner.id,
                status="sent",
                reference="DEV-81793",
                total=8765,
                customer_first_name="Alice",
                customer_last_name="Durand",
                customer_email="alice@example.fr",
            )
        )
        db.commit()
    calls = []

    def stub(**kwargs):
        calls.append(kwargs)
        if "metric" not in kwargs["schema"]["properties"]:
            return {"answer": "Pour [CLIENT], voici [NOMBRE] devis pour [TOTAL] TTC."}
        return {
            **analysis("quotes", continuation=True),
            "draft": "Bonjour [CLIENT], voici votre devis [REFERENCE] de [MONTANT] TTC.",
        }

    monkeypatch.setattr("app.llm.client.haiku_structured", stub)
    message = "Relance Alice Durand DEV-81793, alice@example.fr, 12 rue du Test, 0611223344, IBAN FR760018, secretInconnu"
    r = client.post(BASE, headers=headers, json={"message": message}).json()
    assert "Alice Durand" in r["rows"][0]["draft"]
    assert "DEV-81793" in r["rows"][0]["draft"]
    assert "8 765,00 €" in r["rows"][0]["draft"]
    assert r["answer"] == "Pour Alice Durand, voici 1 devis pour 8 765,00 € TTC."
    follow = client.post(
        BASE,
        headers=headers,
        json={"message": "Plus chaleureux", "threadId": r["thread"]["id"]},
    ).json()
    assert not follow["fallback"] and len(calls) == 4
    for secret in (
        "Alice",
        "Durand",
        "81793",
        "example.fr",
        "rue du Test",
        "0611223344",
        "FR760018",
        "secretInconnu",
        "8765",
        "8 765",
        "Acme",
    ):
        assert secret not in str(calls)
    assert "[CLIENT]" in str(calls)
    monkeypatch.setattr(
        "app.llm.client.haiku_structured", lambda **kw: {"summary": "[SECRET]"}
    )
    degraded = client.post(
        BASE, headers=headers, json={"message": "Tous les devis"}
    ).json()
    assert degraded["fallback"] and degraded["total"] == 8765


def test_advice_and_shared_quota(client, db_sessionmaker, monkeypatch):
    from app.services import assistant_quota

    headers = pro(client, db_sessionmaker)
    calls = []

    def reply(**kwargs):
        calls.append(kwargs)
        return analysis("advice", answer="Voici trois conseils.")

    monkeypatch.setattr("app.llm.client.haiku_structured", reply)
    monkeypatch.setattr(
        assistant_quota, "WINDOWS", (("session", 2, 18000), ("period", 3, 2592000))
    )

    def send(msg, tid=None):
        return client.post(
            BASE, headers=headers, json={"message": msg, "threadId": tid}
        )

    first = send(
        "Comment améliorer mes devis pour Dupont chez ACME, 28000 euros ?"
    ).json()
    assert first["answer"] == "Voici trois conseils."
    assert first["usage"]["session"]["remaining"] == 1
    assert "Dupont" not in str(calls) and "28000" not in str(calls)
    tid = first["thread"]["id"]
    assert send("Un exemple ?", tid).status_code == 200
    assert "un exemple" in str(calls[-1])
    assert "comment ameliorer mes devis" in str(calls[-1])
    assert client.delete(BASE + "/threads/" + tid, headers=headers).status_code == 204
    blocked = send("Bonjour")
    assert blocked.status_code == 429 and blocked.json()["code"] == 31429
    assert 0 < int(blocked.headers["retry-after"]) <= 18000
    assert len(calls) == 2
    quota = client.get(BASE + "/usage", headers=headers).json()
    assert quota["period"]["remaining"] == 1 and quota["session"]["nextAt"]
    assert client.get(BASE + "/threads", headers=headers).json() == []


def test_period_limit_survives_short_window(db_sessionmaker, monkeypatch):
    from fastapi import HTTPException

    from app.models.security_state import RateLimitBucket
    from app.services import assistant_quota

    monkeypatch.setattr(
        assistant_quota, "WINDOWS", (("session", 1, 18000), ("period", 1, 2592000))
    )
    assistant_quota.consume(1)
    with db_sessionmaker() as db:
        for bucket in db.query(RateLimitBucket):
            bucket.hits = [bucket.hits[0] - 19000]
        db.commit()
    assert assistant_quota.usage(1)["session"]["remaining"] == 1
    with pytest.raises(HTTPException) as exc:
        assistant_quota.consume(1)
    assert exc.value.status_code == 429
    assert assistant_quota.usage(2)["period"]["remaining"] == 1


def test_company_reports_and_privacy(client, db_sessionmaker, monkeypatch):
    from datetime import date
    from decimal import Decimal

    from app.models import Invoice, InvoicePayment

    headers = pro(client, db_sessionmaker)
    with db_sessionmaker() as db:
        company = db.query(Company).one()
        company.vat_exempt = False
        company.default_vat_rate = Decimal("0.20")
        other = Company(
            name="Autre", slug="autre", public_id="00000000-0000-0000-0000-000000000003"
        )
        db.add(other)
        db.flush()
        for c in (company, other):
            i = Invoice(
                company_id=c.id,
                reference="FAC-2025-4578",
                customer_name="Camille Dubois",
                amount=1200,
                issued_on=date(2025, 2, 1),
                due_on=date(2025, 3, 1),
            )
            db.add(i)
            db.flush()
            db.add(
                InvoicePayment(
                    company_id=c.id,
                    invoice_id=i.id,
                    amount=300,
                    paid_on=date(2025, 2, 2),
                )
            )
            db.add(
                Invoice(
                    company_id=c.id,
                    reference="AV-2025-0123",
                    customer_name=i.customer_name,
                    kind="credit",
                    credited_invoice_id=i.id,
                    amount=120,
                    issued_on=date(2025, 2, 3),
                )
            )
        db.commit()
    calls = []

    def ask(message, metric, tid=None, **options):
        def model(**kwargs):
            calls.append(kwargs["messages"][0]["content"])
            if "metric" not in kwargs["schema"]["properties"]:
                import re

                keys = re.findall(r"\[[A-Z]+\] = ", calls[-1])
                return {
                    "answer": "Résultat personnalisé : "
                    + " ".join(k[:-3] for k in keys)
                }
            return analysis(metric, **options)

        monkeypatch.setattr("app.llm.client.haiku_structured", model)
        r = client.post(
            BASE, headers=headers, json={"message": message, "threadId": tid}
        )
        assert r.status_code == 200, r.text
        return r.json()

    first = ask(
        "Quel est le chiffre d’affaires de Camille Dubois en 2025 ?",
        "revenue",
        period="explicit",
    )
    assert first["generated"] and "900,00 €" in first["answer"]
    assert "quel est le chiffre d affaires de [CLIENT] en [ANNEE]" in calls[0]
    second = ask(
        "Et les encaissements ?", "payments", first["thread"]["id"], continuation=True
    )
    assert "300,00 €" in second["answer"] and "2025" in second["answer"]
    assert "780,00 €" in ask("Quelles factures restent à payer ?", "due")["answer"]
    assert "180,00 €" in ask("TVA facturée ?", "tax")["answer"]
    assert (
        "Camille Dubois"
        in ask("Liste des clients", "clients", operation="list")["answer"]
    )
    assert "1 200,00 €" in ask("Facture FAC-2025-4578 ?", "invoices")["answer"]
    combined = ask(
        "TVA et encaissements en 2025 ?",
        "tax",
        period="explicit",
        additional=["payments"],
    )
    assert (
        combined["generated"]
        and "180,00 €" in combined["answer"]
        and "300,00 €" in combined["answer"]
    )
    for raw in ("camille", "dubois", "2025", "4578", "300,00", "1200"):
        assert raw not in str(calls).lower()


def test_multi_client_masking_and_history(client, db_sessionmaker, monkeypatch):
    headers = pro(client, db_sessionmaker)
    with db_sessionmaker() as db:
        company = db.query(Company).one()
        for first, last, total in [
            ("Christophe", "Delacroix", 867),
            ("Entreprise", "Conseil", 813),
            ("Autre", "Personne", 999),
        ]:
            db.add(
                Quote(
                    company_id=company.id,
                    customer_first_name=first,
                    customer_last_name=last,
                    total=total,
                    reference=f"DEV-{total}",
                )
            )
        db.commit()

    calls = []

    def model(**kwargs):
        content = kwargs["messages"][0]["content"].lower()
        calls.append(content)
        if "metric" in kwargs["schema"]["properties"]:
            return analysis("quotes", group="client")
        return {"answer": "Total des devis [VALEUR]."}

    monkeypatch.setattr("app.llm.client.haiku_structured", model)
    question = "Compare les devis de Christophe Delacroix et Entreprise Conseil"
    first = client.post(BASE, headers=headers, json={"message": question}).json()
    assert first["generated"] and "867,00" in first["answer"]
    assert "813,00" in first["answer"] and "999,00" not in first["answer"]
    client.post(
        BASE,
        headers=headers,
        json={"message": "Et ce mois ?", "threadId": first["thread"]["id"]},
    )
    assert calls[0].count("[client]") == 2
    assert len(calls) == 4
    for secret in ("christophe", "delacroix", "entreprise conseil", "813", "867"):
        assert secret not in str(calls)


def test_retry_invalid_slots_without_resending_values(monkeypatch):
    from app.services.assistant_ai import Plan, compose
    from app.services.assistant_question import Question

    answers = iter(["[VALEUR] pour [VALEUR]", "La moyenne est de [VALEUR]."])

    def model(**kwargs):
        assert "1464" not in str(kwargs)
        return {"answer": next(answers)}

    monkeypatch.setattr("app.llm.client.haiku_structured", model)
    answer = compose(
        Question("moyenne", None, None),
        [],
        Plan(**analysis("quotes")),
        {"VALEUR": "1464 €"},
    )
    assert answer == "La moyenne est de 1464 €."


def test_zone_change_requires_confirmation(client, db_sessionmaker, monkeypatch):
    headers = pro(client, db_sessionmaker)
    zones = "/api/v1/zones"
    original = client.put(zones, headers=headers, json=[{"postalCode": "69001"}]).json()

    def model(**kwargs):
        assert "paris" not in str(kwargs).lower()
        assert "69001" not in str(kwargs)
        return analysis(
            "change_zone", answer="Confirmez-vous le remplacement par [VILLE] ?"
        )

    monkeypatch.setattr("app.llm.client.haiku_structured", model)

    def propose():
        r = client.post(
            BASE,
            headers=headers,
            json={"message": "change mon secteur d'action et met uniquement paris"},
        ).json()
        assert r["generated"] and "Paris (75)" in r["answer"]
        return BASE + "/threads/" + r["thread"]["id"] + "/zone/" + r["zoneChange"]["id"]

    url = propose()
    assert client.get(zones, headers=headers).json() == original
    client.put(zones, headers=headers, json=[{"postalCode": "33000"}])
    assert client.post(url, headers=headers).status_code == 409
    url = propose()
    assert client.post(url, headers=headers).status_code == 200
    assert client.post(url, headers=headers).status_code == 409
    current = client.get(zones, headers=headers).json()
    assert len(current) == 1 and current[0]["areaCode"] == "75056"
    assert (
        "zoneChange"
        not in client.get(url.split("/zone/")[0], headers=headers).json()["turns"][0][
            "result"
        ]
    )


def test_action_confirmation(client,db_sessionmaker,monkeypatch):
    headers=pro(client,db_sessionmaker)
    monkeypatch.setattr("app.llm.client.haiku_structured",lambda **kw:analysis("dashboard",page="company"))
    def ask(msg):
        r=client.post(BASE,headers=headers,json={"message":msg}).json()
        return BASE+"/threads/"+r["thread"]["id"]+"/actions/"+r["actionId"]+"/"
    def rate():
        return client.get("/api/v1/companies/current",headers=headers).json()["defaultVatRate"]
    original=rate()
    path=ask("Change la TVA par défaut à 5,5 %")
    assert rate()==original
    assert client.post(path+"cancel",headers=headers).status_code==200
    assert client.post(path+"confirm",headers=headers).status_code==409
    assert rate()==original
    path=ask("Change la TVA par défaut à 5,5 %")
    assert client.post(path+"confirm",headers=headers).status_code==200
    assert rate()==0.055
    assert client.post(path+"confirm",headers=headers).status_code==409
    with db_sessionmaker() as db:
        db.add(Quote(company_id=db.query(Company).one().id,status="draft",reference="DEV-2026-001",total=200))
        db.commit()
    path=ask("Supprime le devis DEV-2026-001")
    with db_sessionmaker() as db:
        assert db.query(Quote).count()==1
    assert client.post(path+"confirm",headers=headers).status_code==200
    with db_sessionmaker() as db:
        assert db.query(Quote).count()==0


def test_action_no_arbitrary_execution(client,db_sessionmaker,monkeypatch):
    headers=pro(client,db_sessionmaker)
    monkeypatch.setattr("app.llm.client.haiku_structured",lambda **kw:analysis("dashboard",page="members"))
    r=client.post(BASE,headers=headers,json={"message":"Gère mon équipe"}).json()
    assert r["workspace"]=="members" and "actionId" not in r
    with db_sessionmaker() as db:
        db.query(Membership).one().role="member"
        db.commit()
    r=client.post(BASE,headers=headers,json={"message":"Invite inconnu@example.fr comme admin"}).json()
    assert "actionId" not in r
