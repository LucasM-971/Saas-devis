"""Formulaire de contact du dashboard."""

import app.api.v1.contact as contact_api
from app.config import settings
from app.core.rate_limit import reset_all_limiters
from tests.conftest import register

BODY = {"topic": "bug", "subject": "Export PDF", "message": "Le PDF ne se télécharge pas <b>du tout</b>."}


def test_contact_envoie_au_support(client, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: sent.append(kw))
    headers = register(client)

    r = client.post("/api/v1/contact", data=BODY, headers=headers)

    assert r.status_code == 204, r.text
    assert len(sent) == 1
    assert sent[0]["to"] == settings.support_email
    assert sent[0]["reply_to"] == "alice@acme.fr"
    assert sent[0]["subject"] == "Demande de contact — Quottra"
    assert "&lt;b&gt;du tout&lt;/b&gt;" in sent[0]["html"]


def test_contact_exige_une_connexion(client):
    assert client.post("/api/v1/contact", data=BODY).status_code == 401


def test_contact_valide_le_message(client, monkeypatch):
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: None)
    headers = register(client)
    assert client.post("/api/v1/contact", data={**BODY, "message": "court"}, headers=headers).status_code == 422
    assert client.post("/api/v1/contact", data={**BODY, "topic": "x"}, headers=headers).status_code == 422


def test_contact_limite_le_debit(client, monkeypatch):
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: None)
    headers = register(client)
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    reset_all_limiters()
    codes = [client.post("/api/v1/contact", data=BODY, headers=headers).status_code for _ in range(6)]
    assert codes == [204] * 5 + [429]


def test_contact_joint_images_pdf_videos(client, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: sent.append(kw))
    headers = register(client)
    files = [
        ("files", ("capture.png", b"\x89PNG\r\n\x1a\ndata", "image/png")),
        ("files", ("devis.pdf", b"%PDF-1.4", "application/pdf")),
        ("files", ("bug.mp4", b"\x00\x00\x00\x18ftypmp42video", "video/mp4")),
    ]

    r = client.post("/api/v1/contact", data=BODY, files=files, headers=headers)

    assert r.status_code == 204, r.text
    assert [(a[0], a[2]) for a in sent[0]["attachments"]] == [
        ("piece-jointe-1.png", "image/png"),
        ("piece-jointe-2.pdf", "application/pdf"),
        ("piece-jointe-3.mp4", "video/mp4"),
    ]


# Audit C3 : le type déclaré et le nom du fichier ne suffisent pas.
def test_contact_refuse_un_executable_deguise(client, monkeypatch):
    sent: list[dict] = []
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: sent.append(kw))
    headers = register(client)
    files = [("files", ("bug.mp4", b"MZ\x90\x00 faux executable", "video/mp4"))]
    assert client.post("/api/v1/contact", data=BODY, files=files, headers=headers).status_code == 400
    assert sent == []


def test_contact_refuse_les_autres_formats(client, monkeypatch):
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: None)
    headers = register(client)
    files = [("files", ("script.exe", b"MZ", "application/octet-stream"))]
    assert client.post("/api/v1/contact", data=BODY, files=files, headers=headers).status_code == 400
    files = [("files", ("page.html", b"<html><script>", "image/png"))]
    assert client.post("/api/v1/contact", data=BODY, files=files, headers=headers).status_code == 400


def test_contact_limite_le_poids_et_le_nombre(client, monkeypatch):
    monkeypatch.setattr(contact_api, "send_email", lambda **kw: None)
    monkeypatch.setattr(contact_api, "MAX_ATTACHMENTS_BYTES", 10)
    headers = register(client)
    lourd = [("files", ("a.png", b"x" * 11, "image/png"))]
    assert client.post("/api/v1/contact", data=BODY, files=lourd, headers=headers).status_code == 413
    trop = [("files", (f"{i}.png", b"x", "image/png")) for i in range(6)]
    assert client.post("/api/v1/contact", data=BODY, files=trop, headers=headers).status_code == 400
