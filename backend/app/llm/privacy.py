"""Masquage local des coordonnées facilement reconnaissables avant l'appel IA."""

import re

from app.llm.schemas import HistoryMessage

_EMAIL = re.compile(r"[\w.+%-]+@[\w.-]+\.[A-Z]{2,}", re.IGNORECASE)
_PHONE = re.compile(r"(?<!\w)(?:\+33[ .-]?[1-9]|0[1-9])(?:[ .-]?\d{2}){4}(?!\w)")


def minimize_text(text: str) -> str:
    return _PHONE.sub("[téléphone masqué]", _EMAIL.sub("[e-mail masqué]", text))


def minimize_history(history: list[HistoryMessage]) -> list[HistoryMessage]:
    return [HistoryMessage(role=turn.role, content=minimize_text(turn.content)) for turn in history]


def customer_contacts(history: list[HistoryMessage], message: str) -> tuple[str | None, str | None]:
    text = "\n".join([*(turn.content for turn in history if turn.role == "user"), message])
    email, phone = _EMAIL.findall(text), _PHONE.findall(text)
    return email[-1] if email else None, phone[-1] if phone else None
