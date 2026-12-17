"""Rapports en lecture seule. Les montants ne sont jamais calculés par Haiku."""

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import defer, lazyload

from app.models import (
    Company,
    Invoice,
    InvoicePayment,
    Lead,
    PriceItem,
    Quote,
    ServiceZone,
)
from app.services.assistant_ai import money
from app.services.assistant_memory import LABELS
from app.services.assistant_question import fold
from app.services.invoice_pdf import invoice_vat
from app.services.pricing_engine import compute_discount

MONTHS = [
    "janvier",
    "fevrier",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "aout",
    "septembre",
    "octobre",
    "novembre",
    "decembre",
]
LABEL = {
    "quotes": "Devis TTC",
    "margin": "Marge estimée HT",
    "conversion": "Taux d’acceptation des devis décidés",
    "invoices": "Factures TTC",
    "revenue": "Chiffre d’affaires HT net des avoirs",
    "billed": "Facturé TTC net des avoirs",
    "tax": "TVA nette facturée",
    "payments": "Encaissements TTC",
    "due": "Reste à encaisser TTC",
    "overdue": "Impayés échus TTC",
    "credits": "Avoirs TTC",
    "clients": "Clients distincts par nom",
    "leads": "Prospects",
    "catalog": "Tarifs unitaires",
    "zones": "Zones actives",
}
STATES = {
    **LABELS,
    "paid": "Payée",
    "issued": "Émise",
    "cancelled": "Annulée",
    "new": "Nouveau",
    "converted": "Converti",
    "closed": "Clôturé",
    "contacted": "Contacté",
    "deposit": "Acompte",
}
METHODS = {
    "transfer": "Virement",
    "check": "Chèque",
    "cash": "Espèces",
    "card": "Carte",
    "other": "Autre",
}


def shift(d, n):
    year, month = divmod(d.month - 1 + n, 12)
    return date(d.year + year, month + 1, 1)


def window(period, message, today):
    text = fold(message)
    years = [int(y) for y in re.findall(r"\b(?:19|20)\d\d\b", text)]
    months = [
        MONTHS.index(m) + 1
        for m in re.findall(r"\b(?:" + "|".join(MONTHS) + r")\b", text)
    ]
    if period == "all":
        return None, None
    if period == "explicit":
        if not (years or months):
            raise ValueError
        start = date(years[0] if years else today.year, months[0] if months else 1, 1)
        return start, shift(start, 1 if months else 12)
    if period == "rolling":
        count = re.search(
            r"(\d+)\s*(?:derniers? |dernieres? )?(jours?|mois|semaines?)", text
        )
        if not count or not 1 <= int(count[1]) <= 3650:
            raise ValueError
        n = int(count[1])
        if count[2] == "mois":
            return shift(today, 1 - n), today + timedelta(days=1)
        end = today + timedelta(days=1)
        return end - timedelta(
            days=n * (7 if count[2].startswith("semaine") else 1)
        ), end
    if period in ("today", "yesterday", "week", "last_week"):
        size = 7 if "week" in period else 1
        start = today - timedelta(days=today.weekday() if size == 7 else 0)
        if period in ("yesterday", "last_week"):
            start -= timedelta(days=size)
        return start, start + timedelta(days=size)
    size = 12 if "year" in period else 3 if "quarter" in period else 1
    start = shift(today, -((today.month - 1) % size))
    if period.startswith("last_"):
        start = shift(start, -size)
    return start, shift(start, size)


@dataclass
class Entry:
    when: date
    ref: str
    name: str
    value: Decimal
    status: str = ""
    method: str = ""


def entries(db, cid, metric, today, status):
    def all_rows(model):
        return db.scalars(select(model).where(model.company_id == cid))

    if metric == "leads":
        for l in all_rows(Lead):
            yield Entry(
                l.created_at.date(),
                f"Prospect {l.id}",
                " ".join(x for x in [l.first_name, l.last_name] if x),
                Decimal(1),
                l.status,
            )
        return
    if metric in ("catalog", "zones"):
        for item in all_rows(PriceItem if metric == "catalog" else ServiceZone):
            if item.is_active:
                yield Entry(
                    item.created_at.date(),
                    item.label,
                    "",
                    item.unit_price if metric == "catalog" else Decimal(1),
                )
        return
    stmt = select(Quote).where(Quote.company_id == cid)
    if metric not in ("revenue", "tax"):
        stmt = stmt.options(lazyload(Quote.lines))
    quotes = {q.id: q for q in db.scalars(stmt)}
    names = {
        q.id: " ".join(v for v in (q.customer_first_name, q.customer_last_name) if v)
        for q in quotes.values()
    }
    if metric in ("quotes", "conversion", "margin", "clients"):
        for q in quotes.values():
            value = q.total
            if metric == "margin":
                if q.materials_cost is None or q.labor_cost is None:
                    continue
                value = (
                    q.subtotal
                    - compute_discount(q.subtotal, q.discount_type, q.discount_value)
                    - q.materials_cost
                    - q.labor_cost
                )
            if metric == "conversion" and q.status not in ("accepted", "rejected"):
                continue
            yield Entry(q.created_at.date(), q.reference, names[q.id], value, q.status)
        if metric != "clients":
            return
    invoices = {
        i.id: i
        for i in db.scalars(
            select(Invoice)
            .where(Invoice.company_id == cid)
            .options(defer(Invoice.document_snapshot))
        )
    }

    def customer(i):
        return i.customer_name or names.get(i.quote_id, "")

    paid = defaultdict(Decimal)
    if metric in ("payments", "due", "overdue"):
        for p in all_rows(InvoicePayment):
            i = invoices.get(p.invoice_id)
            if not i or i.kind == "credit":
                continue
            paid[i.id] += p.amount
            if metric == "payments":
                yield Entry(
                    p.paid_on,
                    i.reference,
                    customer(i),
                    p.amount,
                    i.status,
                    METHODS.get(p.method, p.method),
                )
        if metric == "payments":
            return
    credits = defaultdict(Decimal)
    for i in invoices.values():
        if i.kind == "credit":
            credits[i.credited_invoice_id] += i.amount
    company = db.get(Company, cid)
    for i in invoices.values():
        credit = i.kind == "credit"
        if status == "deposit" and i.kind != "deposit":
            continue
        if metric == "credits" and not credit:
            continue
        if metric not in ("revenue", "billed", "tax", "credits") and credit:
            continue
        if (
            i.status == "cancelled"
            and status != "cancelled"
            and not (credits[i.id] and metric in ("revenue", "billed", "tax"))
        ):
            continue
        value = i.amount
        if metric in ("due", "overdue"):
            value -= credits[i.id] + paid[i.id]
            if value <= 0 or (
                metric == "overdue" and (not i.due_on or i.due_on >= today)
            ):
                continue
        if metric in ("revenue", "tax"):
            vat = sum(
                (v.amount for v in invoice_vat(i, quotes.get(i.quote_id), company)),
                Decimal(0),
            )
            value = vat if metric == "tax" else i.amount - vat
        if credit and metric != "credits":
            value = -value
        yield Entry(i.issued_on, i.reference, customer(i), value, i.status)


def report(db, cid, plan, scope, filters, slots):
    if plan.metric in ("contact", "company"):
        detail = contact_report(db, cid, plan.metric, scope)
        slots["DETAILS"] = detail
        return detail
    today = datetime.now(ZoneInfo("Europe/Paris")).date()
    metric = plan.metric
    start, end = window(plan.period, scope["periodText"], today)
    if metric == "payments" and plan.status == "paid":
        plan.status = "all"
    if metric in ("due", "overdue") and plan.status == "issued":
        plan.status = "all"
    if plan.operation == "compare" and not start:
        raise ValueError("Période manquante")
    data = []
    for row in entries(db, cid, metric, today, plan.status):
        if scope.get("customers") and not any(
            re.search(r"(?<!\w)" + re.escape(fold(name)) + r"(?!\w)", fold(row.name))
            for name in scope["customers"]
        ):
            continue
        if scope.get("customer") and not re.search(
            r"(?<!\w)" + re.escape(fold(scope["customer"])) + r"(?!\w)", fold(row.name)
        ):
            continue
        if scope.get("reference") and row.ref.upper() != scope["reference"]:
            continue
        if (
            plan.status not in ("all", "deposit")
            and metric != "conversion"
            and row.status != plan.status
        ):
            continue
        if (
            filters.minimum
            and row.value <= filters.minimum
            or filters.maximum is not None
            and row.value >= filters.maximum
        ):
            continue
        data.append(row)
    data.sort(key=lambda r: r.when, reverse=True)

    def select_period(a, b):
        subset = [r for r in data if not a or a <= r.when < b]
        if metric == "clients":
            subset = list({fold(r.name): r for r in subset if r.name}.values())
        return subset

    def aggregate(items):
        if metric == "conversion":
            return (
                f"{sum(x.status == 'accepted' for x in items)} / {len(items)} · {100 * sum(x.status == 'accepted' for x in items) / len(items):.1f} %"
                if items
                else "aucune décision"
            )
        if metric in ("clients", "leads", "zones") or plan.operation == "count":
            return str(len(items))
        total = sum((r.value for r in items), Decimal(0))
        if plan.operation == "average" and items:
            total /= len(items)
        return money(total)

    rows = select_period(start, end)
    label = LABEL[metric]
    if plan.status != "all" and metric != "conversion":
        label += " · " + STATES.get(plan.status, plan.status)
    if scope.get("customer"):
        slots["CLIENT"] = scope["customer"]
        label += " · " + scope["customer"]
    if start:
        slots["PERIODE"] = f"{start:%d/%m/%Y} – {end - timedelta(days=1):%d/%m/%Y}"
        label += f" · {start:%d/%m/%Y} – {end - timedelta(days=1):%d/%m/%Y}"
    if filters.minimum:
        label += f" · plus de {money(filters.minimum)}"
    if filters.maximum is not None:
        label += f" · moins de {money(filters.maximum)}"
    if metric == "margin":
        label += " · devis aux coûts renseignés"
    if plan.operation == "compare":
        a, b = scope.get("compareText", ""), None
        if a:
            a, b = window("explicit", a, today)
        else:
            b = start
            a = (
                shift(start, -((end.year - start.year) * 12 + end.month - start.month))
                if start.day == end.day == 1
                else start - (end - start)
            )
        slots.update(
            VALEUR=aggregate(rows),
            AVANT=f"{a:%d/%m/%Y} – {b - timedelta(days=1):%d/%m/%Y}",
            PRECEDENT=aggregate(select_period(a, b)),
        )
        return f"{label} : {aggregate(rows)}\nDu {a:%d/%m/%Y} au {b - timedelta(days=1):%d/%m/%Y} : {aggregate(select_period(a, b))}"
    if not rows:
        return label + "\nAucun résultat pour ces critères."
    if plan.operation == "average":
        label += " · moyenne"
    if plan.operation == "count":
        label = "Nombre · " + label
    slots["VALEUR"] = aggregate(rows)
    lines = [label + " · " + aggregate(rows)]
    if metric == "catalog":
        lines = [f"Catalogue · {len(rows)} tarifs actifs"]
    if plan.group != "none":
        groups = defaultdict(list)
        for r in rows:
            key = {
                "month": r.when.strftime("%Y-%m"),
                "year": str(r.when.year),
                "client": r.name,
                "status": STATES.get(r.status, r.status),
                "method": r.method,
            }[plan.group]
            groups[key or "Non renseigné"].append(r)
        keys = (
            sorted(groups)
            if plan.group in ("month", "year")
            else sorted(
                groups,
                key=lambda k: sum(x.value for x in groups[k]),
                reverse=plan.operation != "min",
            )
        )
        lines.extend(f"{k} · {aggregate(groups[k])}" for k in keys[:20])
        if len(keys) > 20:
            lines.append(f"20 groupes affichés sur {len(keys)}.")
    elif plan.operation in ("list", "max", "min") or metric in (
        "catalog",
        "zones",
        "leads",
        "clients",
        "due",
        "overdue",
    ):
        if plan.operation in ("max", "min"):
            rows = sorted(rows, key=lambda x: x.value, reverse=plan.operation == "max")[
                :1
            ]
            lines = [
                label + (" · maximum" if plan.operation == "max" else " · minimum")
            ]
        for row in rows[:15]:
            fields = [row.ref if metric != "clients" else "", row.name]
            if metric not in ("clients", "zones", "leads"):
                fields.append(money(row.value))
            if metric != "clients":
                fields.extend((STATES.get(row.status, ""), row.method))
            lines.append(" · ".join(v for v in fields if v))
        if len(rows) > 15:
            lines.append(f"15 résultats affichés sur {len(rows)}.")
    if metric == "catalog" or (
        plan.operation in ("max", "min") and plan.group == "none"
    ):
        slots.pop("VALEUR", None)
    if len(lines) > 1:
        slots["DETAILS"] = "\n".join(lines[1:])
    return "\n".join(lines)


def contact_report(db, cid, metric, scope):
    if metric == "company":
        company = db.get(Company, cid)
        fields = [
            company.name,
            company.legal_form,
            company.address,
            company.contact_email,
            company.contact_phone,
            f"SIRET {company.siret}" if company.siret else None,
            "Offre " + company.plan,
        ]
        return "\n".join(filter(None, fields))
    name = scope.get("customer")
    ref = scope.get("reference")
    if not name and not ref:
        return "Précisez le nom du client ou la référence du devis ou de la facture."
    contacts = set()
    for model, fields in (
        (
            Quote,
            (
                Quote.customer_first_name,
                Quote.customer_last_name,
                Quote.customer_email,
                Quote.customer_phone,
                Quote.customer_address,
                Quote.reference,
            ),
        ),
        (
            Invoice,
            (
                Invoice.customer_name,
                None,
                Invoice.sent_to,
                None,
                Invoice.customer_address,
                Invoice.reference,
            ),
        ),
        (Lead, (Lead.first_name, Lead.last_name, Lead.email, Lead.phone, None, None)),
    ):
        for first, last, email, phone, address, reference in db.execute(
            select(*fields).where(model.company_id == cid)
        ):
            full = " ".join(filter(None, [first, last]))
            if ref and reference != ref:
                continue
            if name and not re.search(
                r"(?<!\w)" + re.escape(fold(name)) + r"(?!\w)", fold(full)
            ):
                continue
            if email or phone or address:
                contacts.add(" · ".join(filter(None, [full, email, phone, address])))
    return (
        "\n".join(sorted(contacts)[:10])
        or "Aucune coordonnée trouvée pour cette recherche."
    )
