"""Plan d’analyse validé et rédaction sur question masquée."""

import re
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.llm import client
from app.services.assistant_question import Question


def restore(template: str, **values: str) -> str:
    # Un seul passage, même si une valeur client ressemble elle-même à un marqueur.
    return re.sub(r"\[([A-Z]+)\]", lambda m: values[m[1]], template)


def money(amount) -> str:
    return f"{Decimal(str(amount)):,.2f}".replace(",", " ").replace(".", ",") + " €"


class Plan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    metric: Literal[
        "quotes",
        "margin",
        "conversion",
        "invoices",
        "revenue",
        "billed",
        "tax",
        "payments",
        "due",
        "overdue",
        "credits",
        "clients",
        "contact",
        "company",
        "leads",
        "catalog",
        "zones",
        "change_zone",
        "dashboard",
        "advice",
        "clarify",
    ]
    additional: list[
        Literal[
            "tax",
            "payments",
            "revenue",
            "billed",
            "due",
            "overdue",
            "credits",
            "margin",
        ]
    ] = []
    page: Literal["quotes","invoices","template","members","support","leads","chat","settings","subscription","company","newCompany","catalog","zones","audit","home","admin","menu"] | None = None
    operation: Literal["list", "sum", "count", "average", "max", "min", "compare"]
    group: Literal["none", "month", "year", "client", "status", "method"]
    period: Literal[
        "all",
        "today",
        "yesterday",
        "week",
        "last_week",
        "month",
        "last_month",
        "quarter",
        "last_quarter",
        "year",
        "last_year",
        "explicit",
        "rolling",
    ]
    status: Literal[
        "all",
        "paid",
        "issued",
        "cancelled",
        "deposit",
        "new",
        "contacted",
        "closed",
        "converted",
        "accepted",
        "rejected",
        "sent",
        "draft",
        "pending",
        "expired",
        "validated",
    ]
    continuation: bool
    answer: str
    draft: str


SYSTEM = """Tu es l'assistant Quottra pour artisans. Interprète la dernière question anonymisée,
selon le contexte si elle complète la précédente. Les valeurs sont masquées, le serveur les rétablit.
Pour une demande d'action dans le tableau de bord, metric dashboard et page dans la liste autorisée :
quotes (devis), invoices (factures, paiements et avoirs), template (modèle de devis), members (équipe et invitations),
support, leads (prospects), chat (chatbot public), settings (profil, notifications, sécurité, relances),
subscription (abonnement), company (entreprise, TVA), newCompany (créer une entreprise), catalog (tarifs),
zones (zones multiples), audit (journal), home, admin (console plateforme), menu si incertain.
Une demande de consultation ou de calcul reste une analyse. Préparer une relance de devis reste quotes.
Pour limiter une zone à une ville, priorité à change_zone. Hors dashboard, page=null.
Ne prétends jamais avoir exécuté une modification. Choisis un plan de lecture sans SQL. Aucun accès direct, aucune écriture, aucun envoi.
quotes = devis ou relance de devis, margin = marge des devis, conversion = taux acceptés parmi décisions,
invoices = factures, revenue = chiffre d'affaires HT net des avoirs, billed = facturé TTC net des avoirs,
tax = TVA facturée, payments = sommes encaissées, due = reste à encaisser, overdue = impayés échus,
credits = avoirs, clients = clients distincts, leads = prospects, catalog = prix, zones = zones.
Pour remplacer une zone par [VILLE], metric change_zone et answer une courte question de confirmation contenant exactement [VILLE], terminée par ?. Aucune modification déjà effectuée.
contact = coordonnées d'un client précis, company = fiche entreprise (nom, SIRET, adresse, contact, offre).
Une facture impayée est due, overdue seulement si explicitement en retard ou échue.
Meilleurs clients par CA = revenue group client, impayés par client = due group client.
period explicit si année ou mois nommé, rolling pour derniers jours, sinon période calendaire.
additional contient les autres indicateurs à sommer sur la même période, sans répéter metric, sinon [].
Exemple TVA nette et encaissements : metric tax, additional ["payments"], operation sum.
Ne confonds pas le calcul net des avoirs avec une demande distincte de total des avoirs.
Pour un taux de conversion simple, choisis conversion, sum, group none, status all.
Pour plusieurs clients nommés, group client et operation sum. Compare avec la période précédente si compare. continuation vrai si complément de la recherche.
Pour un conseil, un salut ou une aide, metric advice et answer en français naturel sans Markdown.
Ne confonds pas le statut issued (facture) et sent (devis). Pour les avoirs choisis credits.
Pour une demande de données non représentable ou ambiguë, clarify et pose une courte question.
Pour les analyses, answer est une indication de rédaction sans chiffres. Tu rédigeras ensuite la réponse avec les résultats calculés.
Si une question complète change de sujet, choisis continuation false et period all sauf mention expresse.
Une question sans période couvre toutes les dates. Ne déduis pas que tout est limité au mois en cours.
Uniquement pour une relance de devis, écris dans draft une relance courtoise sans signature avec exactement
une occurrence de [CLIENT], [REFERENCE] et [MONTANT] TTC, sans chiffre ni adresse. Sinon draft vide."""


def interpret(question: Question, history: list[str]) -> Plan:
    schema = Plan.model_json_schema()
    schema.pop("title", None)
    for field in schema["properties"].values():
        field.pop("title", None)
    schema["properties"]["page"].pop("default",None)
    schema["required"].append("page")
    schema["properties"]["additional"].pop("default", None)
    schema["required"].append("additional")
    messages = [
        {
            "role": "user",
            "content": "Questions précédentes anonymisées :\n"
            + "\n".join(history[-3:])
            + "\nQuestion actuelle : "
            + question.text,
        }
    ]
    raw = client.haiku_structured(
        system=SYSTEM, messages=messages, schema=schema, max_tokens=2048, effort="low"
    )
    plan = Plan.model_validate(raw)
    plan.additional = list(
        dict.fromkeys(m for m in plan.additional if m != plan.metric)
    )
    if len(plan.additional) > 3:
        raise ValueError("Trop d’indicateurs")
    if len(plan.answer) > 2500 or len(plan.draft) > 1100:
        raise ValueError("Réponse trop longue")
    if plan.draft and (
        sorted(re.findall(r"\[[A-Z]+\]", plan.draft))
        != ["[CLIENT]", "[MONTANT]", "[REFERENCE]"]
        or re.search(r"[\d@<>]|https?:|www\.", plan.draft, re.IGNORECASE)
    ):
        plan.draft = ""
    return plan


def redact_slots(text):
    return re.sub(r"\[([A-Z]+)\]", lambda m: m[1].lower() + " masqué", text)


def compose(
    question: Question,
    history: list[str],
    plan: Plan,
    slots: dict[str, str],
    *,
    empty: bool = False,
    comparison: str = "",
    retry: bool = True,
) -> str:
    """Rédaction indépendante de la valeur des cellules. Seuls leurs rôles sont envoyés."""
    expected = list(slots)
    description = {
        "NOMBRE": "nombre seul, écrire exactement [NOMBRE] devis",
        "TOTAL": "total TTC en euros, devise incluse",
        "VALEUR": "résultat exact, unité déjà incluse",
        "PERIODE": "dates de la période analysée",
        "CLIENT": "nom du client recherché",
        "DETAILS": "liste ou tableau complet, à insérer seul sur une nouvelle ligne",
        "PRECEDENT": "valeur précédente, unité incluse",
        "AVANT": "dates de la période précédente",
    }
    for key, metric in zip(("SECOND", "TIERS", "QUATRIEME"), plan.additional):
        description[key] = "total " + metric + " sur la même période, unité incluse"
    instructions = "\n".join(f"[{key}] = {description[key]}" for key in expected)
    context = {
        "metric": plan.metric,
        "operation": plan.operation,
        "group": plan.group,
        "status": plan.status,
        "period": plan.period,
        "draft": bool(plan.draft),
        "empty": empty,
        "comparison": comparison,
    }
    response = client.haiku_structured(
        system="""Tu es l'assistant Quottra. Réponds directement à la dernière question en français naturel,
en vouvoyant. Rédige une réponse personnalisée en une à trois phrases, texte brut sans Markdown.
Le serveur a exécuté ta recherche. N'explique pas le masquage ni les paramètres techniques.
revenue = CA HT net des avoirs, billed = facturé TTC net des avoirs, payments = encaissé TTC,
due = solde à encaisser, overdue = solde échu, tax = TVA nette, margin = marge estimée HT,
conversion = acceptés parmi les devis acceptés ou refusés. Les montants des devis et factures sont TTC.
Les expressions masquées dans la question ne sont pas des résultats. Ne les recopie jamais.
Écris les résultats complémentaires dans la même réponse. Chaque unité monétaire est déjà incluse.
Utilise exactement une fois chaque marqueur de la liste de résultats, et aucun autre, sans chiffre écrit en dur.
Ne déduis aucune tendance sans indication. Si empty est vrai explique qu'aucun résultat ne correspond.
Ne répète pas les mots. Ne dis jamais qu'une action a été exécutée à part la recherche et la préparation éventuelle d'un brouillon.
Ne mentionne pas d'éléments privés, de références ou de clients non fournis.""",
        messages=[
            {
                "role": "user",
                "content": "Contexte anonymisé : "
                + redact_slots(" / ".join(history[-3:]))
                + "\nQuestion : "
                + redact_slots(question.text)
                + "\nAnalyse : "
                + str(context)
                + "\nMarqueurs de résultat :\n"
                + instructions
                + (
                    "\nVérifie chaque marqueur. Reprends uniquement et exactement : "
                    + ", ".join(f"[{k}]" for k in expected)
                    if not retry
                    else ""
                ),
            }
        ],
        schema={
            "type": "object",
            "properties": {"answer": {"type": "string"}},
            "required": ["answer"],
            "additionalProperties": False,
        },
        max_tokens=1024,
        effort="low",
    )
    text = response.get("answer") if isinstance(response, dict) else None
    if not isinstance(text, str) or not text.strip() or len(text) > 1500:
        raise ValueError("Réponse absente")
    if "DETAILS" in slots and "[DETAILS]" not in text:
        text += "\n[DETAILS]"
    if sorted(re.findall(r"\[([A-Z]+)\]", text)) != sorted(expected) or re.search(
        r"[\d@<>]|https?:|www\.|[\[\]]", re.sub(r"\[[A-Z]+\]", "", text), re.IGNORECASE
    ):
        if retry:
            return compose(
                question,
                history,
                plan,
                slots,
                empty=empty,
                comparison=comparison,
                retry=False,
            )
        raise ValueError("Réponse non vérifiable")
    return restore(
        re.sub(r"\bdevis devis\b", "devis", text.strip(), flags=re.IGNORECASE), **slots
    )
