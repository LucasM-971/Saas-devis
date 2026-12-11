"""Réponses pré-écrites : évitent un appel LLM quand la réponse est connue d'avance.

Volontairement prudent : on ne répond sans IA que sur des messages courts et sans
ambiguïté (politesse, question exacte de la FAQ, suivi d'une demande déjà transmise).
Tout le reste part au LLM.
"""

import re
import unicodedata

from app.llm.schemas import QAItem

# Mots de pure politesse / acquiescement : un message composé uniquement de ceux-ci
# n'appelle pas de réponse « intelligente ».
_POLITE_WORDS = {
    "merci", "beaucoup", "mille", "bcp", "ok", "okay", "oki", "dac", "d", "accord",
    "daccord", "super", "parfait", "top", "genial", "nickel", "cool", "tres", "bien",
    "entendu", "compris", "au", "revoir", "bonne", "journee", "soiree", "a", "bientot",
    "plus", "bye", "ciao", "thanks", "thx", "oui", "vous", "aussi", "de", "rien",
    "bonsoir", "bonjour", "salut", "hello", "coucou", "cordialement", "excellent",
}
_GREETINGS = {"bonjour", "bonsoir", "salut", "hello", "coucou"}
# « oui » / « ok » seuls répondent peut-être à une question de l'IA : il faut un vrai
# remerciement, un au revoir ou une salutation pour répondre sans elle.
_CLOSING = {"merci", "thanks", "thx", "revoir", "bientot", "bye", "ciao"}

# Suivi d'une demande déjà transmise : « quand vais-je recevoir le devis ? », etc.
_STATUS_PATTERNS = (
    r"\bquand\b",
    r"\bdelai",
    r"combien de temps",
    r"\brecu\b|\brecevoir\b|\brecois\b",
    r"\bdes nouvelles\b",
    r"\bou en est\b",
    r"\bsuivi\b",
)
_STATUS_MAX_WORDS = 14

# Questions courtes sur les horaires / la zone d'intervention.
_HOURS_PATTERNS = (r"\bhoraires?\b", r"\bouverts?\b", r"\bouverture\b", r"\bfermes?\b")
_ZONE_PATTERNS = (
    r"\bzones?\b", r"\bsecteurs?\b", r"\bintervenez\b", r"\bdeplacez\b",
    r"\bvous venez\b", r"\bquelles? (villes?|communes?|regions?|departements?)\b",
)
_INFO_MAX_WORDS = 12


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return " ".join(text.split())


def canned_reply(
    message: str,
    *,
    request_sent: bool,
    company_name: str,
    qas: list[QAItem],
    zone_labels: list[str] | None = None,
) -> str | None:
    norm = _normalize(message)
    if not norm:
        return None
    words = norm.split()
    team = f"l'équipe de **{company_name or 'notre entreprise'}**"

    # 1. Question identique à une entrée de la FAQ : la réponse de l'artisan telle quelle.
    for qa in qas:
        if qa.answer.strip() and _normalize(qa.question) == norm:
            return qa.answer.strip()

    short = len(words) <= _INFO_MAX_WORDS

    # 1b. Horaires : réponse de la FAQ qui parle d'horaires, sinon on laisse l'IA.
    if short and any(re.search(p, norm) for p in _HOURS_PATTERNS):
        for qa in qas:
            if qa.answer.strip() and any(
                re.search(p, _normalize(qa.question)) for p in _HOURS_PATTERNS
            ):
                return qa.answer.strip()

    # 1c. Zone d'intervention : liste des zones configurées (question sans lieu précis).
    labels = [z.strip() for z in (zone_labels or []) if z and z.strip()]
    if (
        labels
        and short
        and any(re.search(p, norm) for p in _ZONE_PATTERNS)
        and not re.search(r"\d", norm)
    ):
        liste = ", ".join(f"**{z}**" for z in dict.fromkeys(labels))
        return (
            f"{team.capitalize()} intervient sur : {liste}. "
            "Indiquez-moi votre code postal pour que je vérifie que vous êtes bien couvert."
        )

    # 2. Politesse seule.
    if all(w in _POLITE_WORDS for w in words) and (
        set(words) & _CLOSING or set(words) <= _GREETINGS
    ):
        if request_sent:
            return (
                f"Avec plaisir ! Votre demande est bien entre les mains de {team}, "
                "qui revient vers vous très vite. Bonne journée !"
            )
        if set(words) <= _GREETINGS:
            return "Bonjour ! Parlez-moi de votre projet : je vous aide à obtenir un devis."
        return "Avec plaisir ! Avez-vous une autre question sur votre projet ?"

    # 3. Demande déjà transmise et question de suivi courte.
    if (
        request_sent
        and len(words) <= _STATUS_MAX_WORDS
        and any(re.search(p, norm) for p in _STATUS_PATTERNS)
    ):
        return (
            f"Votre demande a bien été transmise : un expert de {team} la vérifie et "
            "vous recontacte dès que possible avec le devis définitif. "
            "Si vous souhaitez ajouter une précision, écrivez-la ici, elle sera transmise."
        )
    return None
