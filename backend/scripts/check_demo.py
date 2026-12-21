"""Contrôle depuis le conteneur de démo sans accès à des services externes."""

import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener


def check():
    if os.environ.get("ENVIRONMENT") != "demo" or os.environ.get("DISPOSABLE_DATABASE") != "quottrademo":
        raise RuntimeError("Contrôle réservé à la démonstration isolée")
    if any(row.split()[1] == "00000000" for row in Path("/proc/net/route").read_text().splitlines()[1:]):
        raise RuntimeError("Route réseau par défaut présente")
    opener = build_opener(ProxyHandler({}))

    def call(path, body=None, token=None, expected=200):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        data = json.dumps(body).encode() if body is not None else None
        request = Request(f"http://127.0.0.1:8000/api/v1/{path}", data=data, headers=headers)
        try:
            response = opener.open(request, timeout=5)
        except HTTPError as exc:
            response = exc
        with response:
            if response.status != expected:
                raise RuntimeError(f"{path} a répondu {response.status}, attendu {expected}")
            if expected == 200:
                return json.load(response)

    token = call("auth/login", {"email": "demo@quotra.com", "password": "demo1234"})["access_token"]
    for path, expected in (("quotes", 8), ("leads", 4)):
        page = call(path + "/page", token=token)
        if page["total"] != expected:
            raise RuntimeError(f"Jeu de données inattendu pour {path}")
    call("quotes/" + call("quotes/page", token=token)["items"][0]["id"], token=token)
    for path in ("chat/message", "contact", "quotes", "auth/register", "billing", "widget/preview/message"):
        call(path, {}, token, expected=403)
    call("chat/config/demo", token=token, expected=403)
    print("Démo vérifiée : pas de route IPv4 par défaut, lecture et refus conformes.")


if __name__ == "__main__":
    check()
