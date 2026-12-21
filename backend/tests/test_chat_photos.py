"""Photos du chantier envoyées depuis le chat et consultées par l'artisan."""

import io
import uuid
from zipfile import ZipFile

import pytest
from PIL import Image

from tests.conftest import chat_proof

from app.api.v1 import chat as chat_api
from app.config import settings
from app.core.rate_limit import CHAT_PHOTO_COMPANY_DAILY_LIMITER
from app.llm import client as llm_client
from app.llm.schemas import ChatResponse
from app.models import Company, Conversation, ConversationPhoto
from tests.test_conversations_api import _register, env  # noqa: F401



# L'IA est simulée : on garde les messages reçus pour vérifier le contexte transmis.
@pytest.fixture(autouse=True)
def fake_llm(monkeypatch):
    calls = []

    def fake(**kw):
        calls.append(kw)
        return ChatResponse(answer="Merci pour la photo ! Avez-vous choisi vos matériaux ?",
                            buttons=["Je vous laisse choisir"])

    monkeypatch.setattr(llm_client, "generate_reply", fake)
    return calls


def _jpeg(size=(400, 300), exif=None) -> bytes:
    buf = io.BytesIO()
    kwargs = {"exif": exif} if exif is not None else {}
    Image.new("RGB", size, (180, 120, 80)).save(buf, "JPEG", **kwargs)
    return buf.getvalue()


JPEG = _jpeg()


def _public_id(TestingSession, company_id):
    with TestingSession() as s:
        return s.get(Company, company_id).public_id


def _upload(client, public_id, session_uid, data=JPEG, reply=True):
    return client.post(
        "/api/v1/chat/photo",
        data={
            "company_public_id": public_id,
            "session_uid": session_uid,
            "session_token": chat_proof(public_id, session_uid),
            "reply": "true" if reply else "false",
        },
        files={"file": ("chantier.jpg", data, "image/jpeg")},
    )


def test_photo_jointe_puis_visible_par_l_artisan(env):  # noqa: F811
    TestingSession, client = env
    token, company_id = _register(client, f"a-{uuid.uuid4().hex[:6]}@ex.fr", "Peinture Dupont")
    session_uid = str(uuid.uuid4())

    resp = _upload(client, _public_id(TestingSession, company_id), session_uid)
    assert resp.status_code == 200, resp.text
    photo_id = resp.json()["photo_id"]

    with TestingSession() as s:
        conv = s.query(Conversation).filter_by(session_uid=session_uid).one()
        assert conv.transcript[-2]["content"] == chat_api.PHOTO_TURN
        assert conv.transcript[-1]["role"] == "assistant"
        conv_id = conv.id

    headers = {"Authorization": f"Bearer {token}"}
    detail = client.get(f"/api/v1/conversations/{conv_id}", headers=headers).json()
    assert detail["messages"][-2]["photoId"] == photo_id
    assert resp.json()["answer"].startswith("Merci pour la photo")
    assert resp.json()["buttons"] == ["Je vous laisse choisir"]

    img = client.get(f"/api/v1/conversations/{conv_id}/photos/{photo_id}", headers=headers)
    assert img.status_code == 200
    assert img.headers["content-type"] == "image/jpeg"
    assert img.headers["cache-control"] == "no-store"
    assert Image.open(io.BytesIO(img.content)).format == "JPEG"
    archive = client.get("/api/v1/companies/current/export?archive=true", headers=headers)
    with ZipFile(io.BytesIO(archive.content)) as bundle:
        assert bundle.read(f"photos/{photo_id}.jpg") == img.content
        assert session_uid.encode() not in bundle.read("donnees.json")


def test_gps_retire_et_photo_reduite(env):  # noqa: F811
    TestingSession, client = env
    token, company_id = _register(client, f"g-{uuid.uuid4().hex[:6]}@ex.fr", "Plombier")
    exif = Image.Exif()
    exif[0x8825] = {1: "N", 2: (43.0, 36.0, 0.0)}  # GPSInfo
    exif[0x0110] = "Telephone X"  # modèle d'appareil
    data = _jpeg((3000, 2000), exif=exif)
    assert Image.open(io.BytesIO(data)).getexif()

    _upload(client, _public_id(TestingSession, company_id), str(uuid.uuid4()), data)
    with TestingSession() as s:
        stored = s.query(ConversationPhoto).one().data
    img = Image.open(io.BytesIO(stored))
    assert not img.getexif()
    assert max(img.size) == chat_api.MAX_PHOTO_SIDE


def test_plafond_quotidien_par_entreprise(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    _, company_id = _register(client, f"h-{uuid.uuid4().hex[:6]}@ex.fr", "Couvreur")
    monkeypatch.setattr(settings, "rate_limit_enabled", True)
    monkeypatch.setattr(CHAT_PHOTO_COMPANY_DAILY_LIMITER, "limit", 2)
    public_id = _public_id(TestingSession, company_id)
    # Sessions différentes à chaque fois : le plafond par conversation ne joue pas.
    codes = [_upload(client, public_id, str(uuid.uuid4())).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_fichier_corrompu_refuse(env):  # noqa: F811
    TestingSession, client = env
    _, company_id = _register(client, f"i-{uuid.uuid4().hex[:6]}@ex.fr", "Peintre")
    resp = _upload(
        client, _public_id(TestingSession, company_id), str(uuid.uuid4()), JPEG[:40]
    )
    assert resp.status_code == 400


def test_photo_refusee_si_pas_une_image(env):  # noqa: F811
    TestingSession, client = env
    _, company_id = _register(client, f"b-{uuid.uuid4().hex[:6]}@ex.fr", "Maçon")
    resp = _upload(client, _public_id(TestingSession, company_id), str(uuid.uuid4()), b"%PDF-1.4")
    assert resp.status_code == 400


def test_nombre_de_photos_limite(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    _, company_id = _register(client, f"c-{uuid.uuid4().hex[:6]}@ex.fr", "Carreleur")
    monkeypatch.setattr(chat_api, "MAX_PHOTOS_PER_CONVERSATION", 2)
    public_id, session_uid = _public_id(TestingSession, company_id), str(uuid.uuid4())
    assert _upload(client, public_id, session_uid).status_code == 200
    assert _upload(client, public_id, session_uid).status_code == 200
    assert _upload(client, public_id, session_uid).status_code == 409


def test_photo_d_une_autre_entreprise_introuvable(env):  # noqa: F811
    TestingSession, client = env
    _, company_a = _register(client, f"d-{uuid.uuid4().hex[:6]}@ex.fr", "A")
    token_b, _ = _register(client, f"e-{uuid.uuid4().hex[:6]}@ex.fr", "B")
    session_uid = str(uuid.uuid4())
    photo_id = _upload(client, _public_id(TestingSession, company_a), session_uid).json()["photo_id"]
    with TestingSession() as s:
        conv_id = s.get(ConversationPhoto, int(photo_id)).conversation_id
    resp = client.get(
        f"/api/v1/conversations/{conv_id}/photos/{photo_id}",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert resp.status_code == 404


def test_une_seule_reponse_par_lot_de_photos(env, fake_llm):  # noqa: F811
    TestingSession, client = env
    _, company_id = _register(client, f"j-{uuid.uuid4().hex[:6]}@ex.fr", "Menuisier")
    public_id, session_uid = _public_id(TestingSession, company_id), str(uuid.uuid4())
    first = _upload(client, public_id, session_uid, reply=False).json()
    last = _upload(client, public_id, session_uid).json()
    assert first["answer"] is None
    assert last["answer"]
    assert len(fake_llm) == 1
    # L'IA reçoit la première photo dans l'historique et la seconde comme message.
    assert fake_llm[0]["message"] == chat_api.PHOTO_TURN
    assert [m.content for m in fake_llm[0]["history"]] == [chat_api.PHOTO_TURN]


def test_ia_indisponible_accuse_reception(env, monkeypatch):  # noqa: F811
    TestingSession, client = env
    _, company_id = _register(client, f"k-{uuid.uuid4().hex[:6]}@ex.fr", "Électricien")

    def boom(**kw):
        raise llm_client.LLMUnavailable("panne")

    monkeypatch.setattr(llm_client, "generate_reply", boom)
    resp = _upload(client, _public_id(TestingSession, company_id), str(uuid.uuid4()))
    assert resp.status_code == 200
    assert resp.json()["answer"] == chat_api._PHOTO_THANKS


def test_photo_au_quota_propose_le_rappel_sans_ia(env, fake_llm, monkeypatch):  # noqa: F811
    sessions, client = env
    _, company_id = _register(client, "quota-photo@example.fr", "Atelier")
    monkeypatch.setattr(chat_api, "_quota_blocked", lambda *args: True)
    response = _upload(client, _public_id(sessions, company_id), str(uuid.uuid4()))
    assert response.status_code == 200
    data = response.json()
    assert data["callback_form"] and data["limit_reached"]
    assert data["buttons"] == [] and not fake_llm
