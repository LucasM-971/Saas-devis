"""Assistant privé. Recherche locale et rédaction Haiku sur marqueurs."""

import json
import re
from datetime import UTC, datetime, timedelta

from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select

from app.api.deps import ActiveMembership, CurrentUser, DbSession
from app.api.v1.zones import ZoneIn, list_zones, replace_zones
from app.config import settings
from app.core.field_crypto import decrypt_value, encrypt_value
from app.core.rate_limit import SlidingWindowLimiter, check_rate_limit, llm_capacity
from app.llm.client import LLMUnavailable
from app.models import AssistantThread, AssistantTurn, Company, Quote, ServiceZone
from app.services import assistant_actions, assistant_ai, assistant_quota, assistant_zones
from app.services.access import internal_assistant_allowed
from app.services.assistant_memory import LABELS, Filters, local
from app.services.assistant_question import anonymize, fold
from app.services.assistant_reports import report
from app.services.permissions import require_admin, require_writer


def private(response: Response, membership: ActiveMembership, db: DbSession):
    require_writer(membership)
    company = db.get(Company, membership.company_id)
    if not company or not internal_assistant_allowed(db, company):
        raise HTTPException(403, "Assistant interne réservé à l’abonnement Pro.")
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(
    prefix="/api/v1/assistant", tags=["assistant"], dependencies=[Depends(private)]
)
_LIMIT = SlidingWindowLimiter(15, 60, "internal_assistant")


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    message: str = Field(min_length=1, max_length=500)
    threadId: str | None = Field(default=None, pattern=r"^[1-9][0-9]{0,18}$")


class Rename(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=80)


def seal(value):
    # JSON enveloppe même les chaînes commençant par le préfixe du chiffrement.
    raw = json.dumps(value, ensure_ascii=False)
    if settings.assistant_encryption_key:
        return (
            "chat1:"
            + Fernet(settings.assistant_encryption_key).encrypt(raw.encode()).decode()
        )
    return encrypt_value(raw)


def read(value):
    if value.startswith("chat1:"):
        return json.loads(
            Fernet(settings.assistant_encryption_key).decrypt(value[6:].encode())
        )
    return json.loads(decrypt_value(value))


def summary(thread):
    return {
        "id": str(thread.id),
        "title": read(thread.title),
        "updatedAt": thread.updated_at.replace(tzinfo=UTC).isoformat(),
    }


def owned(db, membership, thread_id, *, lock=False):
    stmt = select(AssistantThread).where(
        AssistantThread.id == thread_id, AssistantThread.membership_id == membership.id
    )
    thread = db.scalar(stmt.with_for_update() if lock else stmt)
    if thread is None:
        raise HTTPException(404, "Conversation introuvable")
    return thread


@router.get("/threads")
def threads(db: DbSession, membership: ActiveMembership):
    stmt = (
        select(AssistantThread)
        .where(AssistantThread.membership_id == membership.id)
        .order_by(AssistantThread.updated_at.desc(), AssistantThread.id.desc())
    )
    return [summary(t) for t in db.scalars(stmt)]


@router.get("/threads/{thread_id}")
def detail(thread_id: int, db: DbSession, membership: ActiveMembership):
    thread = owned(db, membership, thread_id)
    turns = []
    drafts = []
    stmt = (
        select(AssistantTurn)
        .where(AssistantTurn.thread_id == thread.id)
        .order_by(AssistantTurn.id)
    )
    for turn in db.scalars(stmt):
        data = read(turn.payload)
        turns.append(
            {"id": turn.id, "message": data["message"], "result": data["result"]}
        )
        drafts.extend(row for row in data["result"]["rows"] if row["draft"])
    # Ne pas archiver les adresses. Réafficher uniquement les destinataires encore valides.
    if drafts:
        contacts = dict(
            db.execute(
                select(Quote.id, Quote.customer_email).where(
                    Quote.company_id == membership.company_id,
                    Quote.status == "sent",
                    Quote.id.in_({int(row["id"]) for row in drafts}),
                )
            ).all()
        )
        for row in drafts:
            row["email"] = contacts.get(int(row["id"]))
    return {**summary(thread), "turns": turns}


@router.patch("/threads/{thread_id}")
def rename(thread_id: int, body: Rename, db: DbSession, membership: ActiveMembership):
    thread = owned(db, membership, thread_id, lock=True)
    thread.title = seal(body.title)
    thread.updated_at = datetime.now(UTC).replace(tzinfo=None)
    db.commit()
    return summary(thread)


@router.delete("/threads/{thread_id}", status_code=204)
def remove(thread_id: int, db: DbSession, membership: ActiveMembership):
    db.delete(owned(db, membership, thread_id, lock=True))
    db.commit()


@router.get("/usage")
def usage(membership: ActiveMembership):
    return assistant_quota.usage(membership.company_id)


@router.post("/threads/{thread_id}/actions/{proposal_id}/{decision}")
def decide(thread_id:int,proposal_id:str,decision:str,db:DbSession,membership:ActiveMembership,user:CurrentUser):
    thread=owned(db,membership,thread_id,lock=True)
    turn=db.scalar(select(AssistantTurn).where(AssistantTurn.thread_id==thread.id).order_by(AssistantTurn.id.desc()).limit(1).with_for_update())
    data=read(turn.payload) if turn else {}
    if decision not in ("confirm","cancel") or data.get("result",{}).get("actionId")!=proposal_id:
        raise HTTPException(409,"Proposition inactive.")
    item=data["context"].pop("pendingAction")
    label=data["result"]["answer"]
    result={"answer":("Modification confirmée" if decision=="confirm" else "Action annulée")+" · "+label,"rows":[]}
    data["result"]=result
    turn.payload=seal(data)
    if decision=="cancel":
        db.commit()
    else:
        if datetime.now(UTC).replace(tzinfo=None)-turn.created_at>timedelta(minutes=15):
            raise HTTPException(409,"Proposition expirée.")
        assistant_actions.execute(db,membership,user,item)
    return result


@router.post("/threads/{thread_id}/zone/{proposal_id}")
def confirm_zone(
    thread_id: int, proposal_id: str, db: DbSession, membership: ActiveMembership
):
    require_admin(membership)
    thread = owned(db, membership, thread_id, lock=True)
    turn = db.scalar(
        select(AssistantTurn)
        .where(AssistantTurn.thread_id == thread.id)
        .order_by(AssistantTurn.id.desc())
        .limit(1)
        .with_for_update()
    )
    data = read(turn.payload) if turn else {}
    proposal = data.get("result", {}).get("zoneChange")
    if not proposal or proposal["id"] != proposal_id:
        raise HTTPException(409, "Cette proposition n’est plus active.")
    db.scalar(
        select(Company.id).where(Company.id == membership.company_id).with_for_update()
    )
    active_ids = db.scalars(
        select(ServiceZone.id)
        .where(
            ServiceZone.company_id == membership.company_id,
            ServiceZone.is_active.is_(True),
        )
        .order_by(ServiceZone.id)
        .with_for_update()
    )
    if [str(zone_id) for zone_id in active_ids] != [
        z["id"] for z in proposal["previous"]
    ]:
        raise HTTPException(409, "Les zones ont changé. Renouvelez la demande.")
    result = {
        "answer": f"Zone d’intervention mise à jour. Vous intervenez uniquement à {proposal['label']}.",
        "rows": [],
    }
    data["result"] = result
    turn.payload = seal(data)
    # La route des zones journalise le changement et valide la transaction commune.
    replace_zones(
        [ZoneIn(areaType="commune", areaCode=proposal["code"])], db, membership
    )
    return result


@router.post("")
def ask(body: Question, db: DbSession, membership: ActiveMembership):
    check_rate_limit(_LIMIT, str(membership.id))
    context = {}
    if body.threadId:
        thread = owned(db, membership, int(body.threadId), lock=True)
        last = db.scalar(
            select(AssistantTurn.payload)
            .where(AssistantTurn.thread_id == thread.id)
            .order_by(AssistantTurn.id.desc())
            .limit(1)
            .with_for_update()
        )
        if last:
            context = read(last)["context"]
    else:
        thread = AssistantThread(
            membership_id=membership.id, title=seal(" ".join(body.message.split())[:80])
        )
        db.add(thread)
        db.flush()
    previous = (
        Filters.model_validate(context["filters"]) if "filters" in context else None
    )
    city = assistant_zones.requested_city(body.message)
    masked = anonymize(db, membership.company_id, body.message)
    if city:
        masked.text = "change mon secteur d action et mets uniquement [VILLE]"
    history = context.get("maskedQuestionsV2", [])[-3:]
    try:
        filters = local(body.message, previous, context.get("rows"))
    except ValueError:
        filters = Filters(status="unsupported")
    with llm_capacity(db, membership.company_id, "Assistant · analyse"):
        assistant_quota.consume(membership.company_id)
        try:
            plan = assistant_ai.interpret(masked, history)
        except (LLMUnavailable, ValueError):
            plan = None
    slots = {}
    context.pop("pendingAction",None)
    page=assistant_actions.destination(body.message,plan)
    if city:
        result = assistant_zones.prepare(
            city, membership, list_zones(db, membership), plan
        )
        context = {}
    elif page:
        result,context=assistant_actions.prepare(db,membership,body.message,page)
    elif plan and plan.metric == "change_zone":
        result = {
            "answer": "Précisez la ville, par exemple « Limite ma zone à Paris ».",
            "rows": [],
        }
    else:
        result, context = respond(
            db, membership, body.message, masked, plan, filters, context, slots
        )
    if (
        plan
        and not city
        and not page
        and plan.metric not in ("clarify", "advice", "change_zone")
        and not result.pop("clarification", False)
    ):
        try:
            with llm_capacity(db, membership.company_id, "Assistant · rédaction"):
                answer = assistant_ai.compose(
                    masked,
                    history,
                    plan,
                    slots,
                    empty=not any(k in slots for k in ("TOTAL", "DETAILS", "VALEUR"))
                    or result.get("count") == 0,
                )
            result["calculation"] = result["answer"]
            result["answer"] = answer
            result["generated"] = True
        except (LLMUnavailable, ValueError):
            result["fallback"] = True
    context["maskedQuestionsV2"] = [*history, masked.text][-3:]
    snapshot = {**result, "rows": [{**r, "email": None} for r in result["rows"]]}
    db.add(
        AssistantTurn(
            thread_id=thread.id,
            payload=seal(
                {"message": body.message, "result": snapshot, "context": context}
            ),
        )
    )
    thread.updated_at = datetime.now(UTC).replace(tzinfo=None)
    db.commit()
    return {
        **result,
        "thread": summary(thread),
        "usage": assistant_quota.usage(membership.company_id),
    }


def respond(db, membership, message, masked, plan, filters, context, slots):
    def plain(answer, fallback=False):
        return {"answer": answer, "fallback": fallback, "rows": []}

    text = fold(message)
    if not plan:
        if filters.status == "unsupported" or re.search(
            r"factur|chiffre|encaisse|marge|prospect|impaye", text
        ):
            return plain(
                "Haiku est indisponible. Réessayez votre analyse dans un instant.", True
            ), context
    elif plan.metric in ("advice", "clarify"):
        return plain(
            plan.answer or "Pouvez-vous préciser la donnée et la période souhaitées ?"
        ), context
    if (
        plan
        and re.match(r"^(?:quels?|quelles?|combien|donne|liste|montre|affiche)\b", text)
        and not re.search(
            r"\b(ces|memes?|parmi|ceux|celles|eux|leur|ses|lui|cette periode)\b", text
        )
    ):
        plan.continuation = False
        if not re.search(
            r"\b(jours?|hier|aujourd|semaine|mois|annee|an|trimestre|depuis|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|(?:19|20)\d{2})\b",
            text,
        ):
            plan.period = "all"
    if (
        plan
        and plan.metric == "conversion"
        and not re.search(r"compar|versus|evolution|variation|\bvs\b", text)
    ):
        plan.operation = "sum"
        plan.status = "all"
        if plan.group == "status":
            plan.group = "none"
    if (
        plan
        and masked.customers
        and re.match(r"^et pour ", text)
        and context.get("scope")
        and not re.search(r"factur|devis|tva|encaisse|chiffre|marge", text)
    ):
        plan.continuation = True
        for key in ("metric", "group", "operation", "status", "period"):
            setattr(plan, key, context["scope"][key])
    scope = dict(context.get("scope", {})) if plan and plan.continuation else {}
    if (
        plan
        and plan.continuation
        and scope.get("metric")
        and re.match(
            r"^(?:et |pour |sur )?(?:le mois |la semaine |l.annee |ce mois|cette annee|en (?:19|20)\d\d)",
            text,
        )
        and not re.search(
            r"factur|chiffre|encaisse|devis|client|prospect|relanc|tva", text
        )
    ):
        plan.metric = scope["metric"]
        plan.group = scope["group"]
        plan.operation = scope["operation"]
        plan.status = scope["status"]
    if masked.customers or masked.reference:
        scope.pop("reference", None)
        scope.pop("customers", None)
        scope.pop("customer", None)
        filters.reference = None
        filters.quote_id = None
    if masked.customer:
        scope["customer"] = masked.customer
    elif masked.customers:
        if (
            not plan
            or plan.metric in ("contact", "company", "advice", "clarify")
            or plan.draft
        ):
            return {
                **plain("Précisez un seul client pour cette demande."),
                "clarification": True,
            }, context
        scope["customers"] = list(masked.customers)
        plan.group = "client"
        if plan.operation == "compare":
            plan.operation = "sum"
    if masked.reference:
        scope["reference"] = masked.reference
    if plan:
        if plan.metric in ("due", "overdue", "invoices") and re.search(
            r"impaye|en retard|echue|non payee|reste a payer", text
        ):
            plan.metric = "overdue" if re.search(r"en retard|echue", text) else "due"
        scope.update(
            metric=plan.metric,
            group=plan.group,
            operation=plan.operation,
            status=plan.status,
        )
        reuse_dates = (
            plan.continuation
            and scope.get("period") == plan.period
            and plan.period in ("explicit", "rolling")
            and not re.search(
                r"\d|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre",
                text,
            )
        )
        if not reuse_dates and (plan.period != "all" or not scope.get("period")):
            scope["period"] = plan.period
            parts = re.split(
                r"\b(?:vs|versus|contre|compare a|par rapport a)\b", text, maxsplit=1
            )
            scope["periodText"] = parts[0]
            if plan.operation == "compare" and len(parts) == 1:
                years = re.findall(r"\b(?:19|20)\d{2}\b", text)
                if len(years) == 2:
                    parts = years
                    scope["periodText"] = years[0]
                    plan.period = scope["period"] = "explicit"
            scope["compareText"] = (
                parts[1]
                if len(parts) > 1 and re.search(r"\b(?:19|20)\d\d\b", parts[1])
                else ""
            )
        else:
            plan.period = scope["period"]
        if (
            plan.metric == "quotes"
            and not plan.continuation
            and not re.search(r"\b(premier|dernier|deuxieme|second|troisieme)\b", text)
        ):
            try:
                filters = local(message)
            except ValueError:
                return {
                    **plain("Précisez le montant ou le délai recherché."),
                    "clarification": True,
                }, context
        if plan.metric == "quotes" and (plan.draft or re.search("relanc", text)):
            filters.status = "sent"
            filters.reminder = filters.unanswered = True
        if plan.metric == "quotes" and filters.status == "unsupported":
            filters = Filters(status="all")
        if plan.metric == "quotes" and plan.status in LABELS and not filters.reminder:
            filters.status = plan.status
        if (
            plan.additional
            or plan.metric != "quotes"
            or (
                not filters.reminder
                and (
                    plan.period != "all"
                    or plan.group != "none"
                    or plan.operation in ("average", "max", "min", "compare")
                )
            )
        ):
            if not plan.continuation and not re.search(
                r"(?:plus de|moins de|[<>]|superieur|inferieur)", text
            ):
                filters = Filters()
            if (
                plan.metric == "quotes"
                and plan.status == "all"
                and filters.status in LABELS
            ):
                plan.status = filters.status
            try:
                answer = report(db, membership.company_id, plan, scope, filters, slots)
                for key, metric in zip(
                    ("SECOND", "TIERS", "QUATRIEME"), plan.additional
                ):
                    extra = plan.model_copy(
                        update={
                            "metric": metric,
                            "status": "all",
                            "operation": "sum",
                            "group": "none",
                            "additional": [],
                        }
                    )
                    values = {}
                    detail = report(
                        db, membership.company_id, extra, scope, filters, values
                    )
                    slots[key] = values.get("VALEUR", "aucun résultat")
                    answer += "\n" + detail
            except ValueError:
                return {
                    **plain(
                        "Précisez la période, par exemple « en mars 2026 » ou « ce trimestre »."
                    ),
                    "clarification": True,
                }, context
            return plain(answer), {"scope": scope, "filters": filters.model_dump()}
    if scope.get("reference"):
        filters.reference = scope["reference"]
    result = search(filters, db, membership, scope.get("customer"), plan)
    if result["count"]:
        slots.update(
            NOMBRE=str(result["count"]), TOTAL=assistant_ai.money(result["total"])
        )
    if scope.get("customer"):
        slots["CLIENT"] = scope["customer"]
    return result, {
        "scope": scope,
        "filters": filters.model_dump(),
        "rows": [{"id": r["id"]} for r in result["rows"]],
    }


def search(filters, db, membership, customer, plan):
    status = filters.status
    conditions = [Quote.company_id == membership.company_id]
    labels = [LABELS.get(status, "Tous statuts")]
    if customer:
        conditions.append(
            func.concat_ws(
                " ", Quote.customer_first_name, Quote.customer_last_name
            ).contains(customer, autoescape=True)
        )
        labels.append(customer)
    if status != "all":
        conditions.append(Quote.status == status)
    if filters.minimum:
        conditions.append(Quote.total > filters.minimum)
        labels.append(f"plus de {filters.minimum} € TTC")
    if filters.maximum is not None:
        conditions.append(Quote.total < filters.maximum)
        labels.append(f"moins de {filters.maximum} € TTC")
    if filters.reference:
        conditions.append(Quote.reference == filters.reference)
        labels.append(filters.reference)
    if filters.quote_id:
        conditions.append(Quote.id == filters.quote_id)
        labels.append("devis sélectionné")
    if filters.unanswered:
        conditions.append(Quote.email_reply_count == 0)
        labels.append("sans réponse enregistrée")
    if filters.days:
        conditions.append(
            Quote.sent_at
            <= datetime.now(UTC).replace(tzinfo=None) - timedelta(days=filters.days)
        )
        labels.append(f"depuis au moins {filters.days} j")
    count, total = db.execute(
        select(func.count(Quote.id), func.sum(Quote.total)).where(*conditions)
    ).one()
    quotes = db.scalars(
        select(Quote)
        .where(*conditions)
        .order_by(Quote.created_at.desc(), Quote.id.desc())
        .limit(10)
    )
    if not count:
        labels.insert(0, "Aucun devis ne correspond à ces critères.")
    rows = []
    for q in quotes:
        draft = None
        if filters.reminder:
            draft = (
                f"Bonjour,\n\nJe reviens vers vous au sujet du devis {q.reference}. "
                "Avez-vous des questions ou souhaitez-vous que nous en discutions ?\n\nBien cordialement"
            )
        if filters.reminder and plan and plan.draft:
            name = " ".join(
                x for x in (q.customer_first_name, q.customer_last_name) if x
            )
            draft = assistant_ai.restore(
                plan.draft,
                CLIENT=name or "Madame, Monsieur",
                REFERENCE=q.reference,
                MONTANT=assistant_ai.money(q.total),
            )
        rows.append(
            {
                "id": str(q.id),
                "reference": q.reference,
                "status": LABELS[q.status],
                "total": float(q.total),
                "email": q.customer_email if draft else None,
                "draft": draft,
            }
        )
    return {
        "summary": None,
        "answer": " · ".join(labels),
        "count": count,
        "total": float(total or 0),
        "rows": rows,
        "fallback": plan is None,
    }
