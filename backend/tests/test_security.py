import base64
import json
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from app.core.security import (
    create_access_token,
    decode_token,
    hash_password,
    token_version,
    verify_password,
)


def _b64(data: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")


def test_hash_verify_roundtrip():
    h = hash_password("motdepasse1234!")
    assert h != "motdepasse1234!"
    assert verify_password("motdepasse1234!", h)
    assert not verify_password("mauvais", h)


def test_mot_de_passe_long_aucune_troncature():
    prefix = "é" * 36
    stored = hash_password(prefix + "A!")
    assert stored.startswith("$argon2id$")
    assert verify_password(prefix + "A!", stored)
    assert not verify_password(prefix + "B!", stored)
    old = bcrypt.hashpw(prefix.encode(), bcrypt.gensalt(rounds=4)).decode()
    assert not verify_password(prefix + "A!", old)


def test_token_roundtrip():
    token = create_access_token("42")
    assert decode_token(token) == "42"


def test_decode_invalid_token():
    assert decode_token("pas.un.vrai.token") is None


def test_expired_token_is_rejected():
    token = create_access_token("42", expires_minutes=-1)
    assert decode_token(token) is None


def test_token_signed_with_another_key_is_rejected():
    exp = datetime.now(timezone.utc) + timedelta(minutes=5)
    other_key = "une-autre-cle-secrete-de-test-assez-longue"
    token = jwt.encode({"sub": "42", "exp": exp}, other_key, algorithm="HS256")
    assert decode_token(token) is None
    assert token_version(token) == -1


def test_unsigned_token_is_rejected():
    # alg « none » : jeton sans signature, à refuser quel que soit son contenu.
    exp = int((datetime.now(timezone.utc) + timedelta(minutes=5)).timestamp())
    token = f"{_b64({'alg': 'none', 'typ': 'JWT'})}.{_b64({'sub': '42', 'ver': 0, 'exp': exp})}."
    assert decode_token(token) is None
    assert token_version(token) == -1


def test_token_version_is_carried():
    assert token_version(create_access_token("42", version=3)) == 3
