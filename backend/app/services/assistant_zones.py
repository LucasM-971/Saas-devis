"""Préparation locale d'un remplacement de zone. Seul un clic peut l'appliquer."""

import re
from uuid import uuid4

from app.services.assistant_question import fold
from app.services.geo import matching_communes
from app.services.permissions import ADMIN_ROLES


def requested_city(message):
    text = " ".join(fold(message).replace("’", "'").split()).strip(" .!?")
    match = re.fullmatch(
        r"(?:peux[- ]tu |je veux |je voudrais )?(?:change[rz]?|modifie[rz]?|remplace[rz]?|limite[rz]?|defini[rs]|mets?) "
        r"(?:(?:mon|ma|mes|le|la|les|notre|nos) )?(?:secteurs?|zones?|perimetre)"
        r"(?: d[' ](?:action|intervention|activite))?[, :]*"
        r"(?:(?:et )?(?:mets?|mettre|garde|garder) )?(?:(?:par|sur|a|pour|avec|uniquement|seulement) )*"
        r"(.+?)",
        text,
    )
    if not match:
        return None
    return re.sub(r"(?: uniquement| seulement| svp| s'il te plait)+$", "", match[1])


def prepare(city, membership, zones, plan):
    result = {"rows": [], "fallback": plan is None}
    if membership.role not in ADMIN_ROLES:
        result["answer"] = (
            "Seuls le propriétaire et les administrateurs peuvent modifier les zones d’intervention."
        )
        return result
    matches = matching_communes(city)
    if len(matches) != 1:
        result["answer"] = (
            "Je ne peux pas identifier une commune unique. Vérifiez le nom ou choisissez la commune dans les paramètres des zones d’intervention."
        )
        return result
    target = matches[0]
    label = f"{target.name} ({target.departement})"
    if (
        len(zones) == 1
        and zones[0].areaType == "commune"
        and zones[0].areaCode == target.insee
    ):
        result["answer"] = f"Votre intervention est déjà limitée à {label}."
        return result
    question = "Voulez-vous limiter votre zone d’intervention à [VILLE] ?"
    if (
        plan
        and plan.metric == "change_zone"
        and plan.answer.count("[VILLE]") == 1
        and plan.answer.endswith("?")
        and not re.search(r"[\d@<>]|https?:|[\[\]]", plan.answer.replace("[VILLE]", ""))
    ):
        question = plan.answer
        result["generated"] = True
    result.update(
        answer=question.replace("[VILLE]", label),
        zoneChange={
            "id": uuid4().hex,
            "label": label,
            "code": target.insee,
            "previous": [{"id": z.id, "label": z.label} for z in zones],
        },
    )
    return result
