"""Chiffrement applicatif des champs sensibles en base (IBAN, BIC).

Fernet (AES-128-CBC + HMAC-SHA256). Clé : FIELD_ENCRYPTION_KEY si définie, sinon
dérivée de SECRET_KEY. Les deux restent acceptées au déchiffrement (MultiFernet) :
on peut ajouter FIELD_ENCRYPTION_KEY plus tard sans perdre les données existantes.
Une valeur en clair héritée (avant migration) est relue telle quelle.
"""

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from sqlalchemy import String
from sqlalchemy.types import TypeDecorator

from app.config import settings

PREFIX = "enc1:"


def _derived_key(secret: str) -> bytes:
    digest = hashlib.sha256(b"quotra-field-encryption:" + secret.encode()).digest()
    return base64.urlsafe_b64encode(digest)


@lru_cache(maxsize=1)
def _fernet() -> MultiFernet:
    keys = []
    if settings.field_encryption_key:
        keys.append(Fernet(settings.field_encryption_key.encode()))
    keys.append(Fernet(_derived_key(settings.secret_key)))
    return MultiFernet(keys)


def encrypt_value(value: str | None) -> str | None:
    if value is None or value.startswith(PREFIX):
        return value
    return PREFIX + _fernet().encrypt(value.encode()).decode()


def decrypt_value(value: str | None) -> str | None:
    if value is None or not value.startswith(PREFIX):
        return value  # clair hérité
    try:
        return _fernet().decrypt(value[len(PREFIX):].encode()).decode()
    except InvalidToken as exc:
        raise RuntimeError("Champ chiffré illisible : clé FIELD_ENCRYPTION_KEY/SECRET_KEY changée ?") from exc


class EncryptedString(TypeDecorator):
    impl = String(255)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return encrypt_value(value)

    def process_result_value(self, value, dialect):
        return decrypt_value(value)
