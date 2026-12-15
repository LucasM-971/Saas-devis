"""Règle de complexité des mots de passe : 15 caractères minimum dont un caractère spécial."""

from typing import Annotated

from pydantic import AfterValidator, Field

PASSWORD_MIN_LENGTH = 15


def password_problem(password: str) -> str | None:
    """Renvoie la raison du refus, ou None si le mot de passe respecte la règle."""
    if len(password) < PASSWORD_MIN_LENGTH:
        return "Mot de passe trop court"
    if not any(not c.isalnum() and not c.isspace() for c in password):
        return "Le mot de passe doit contenir au moins un caractère spécial"
    return None


def _check(password: str) -> str:
    problem = password_problem(password)
    if problem:
        raise ValueError(problem)
    return password


NewPassword = Annotated[str, Field(max_length=128), AfterValidator(_check)]
