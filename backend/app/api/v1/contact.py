"""Formulaire de contact : un utilisateur connecté écrit à l'équipe Quottra."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.api.deps import CurrentUser
from app.config import settings
from app.core.rate_limit import CONTACT_LIMITER, check_rate_limit
from app.email.notifications import contact_email
from app.email.sender import send_email

router = APIRouter(prefix="/api/v1/contact", tags=["contact"])

ContactTopic = Literal["question", "bug", "facturation", "suggestion", "autre"]


MIB = 1024 * 1024
MAX_FILES = 5
# Total des pièces jointes : sous la limite des messageries (≈ 25 Mo une fois encodé en base64).
MAX_ATTACHMENTS_BYTES = 15 * MIB
# Le type vient du contenu, jamais de l'en-tête ni du nom envoyés par le client (audit C3).
_FTYP = {
    b"heic": ("image/heic", "heic"), b"heix": ("image/heic", "heic"), b"mif1": ("image/heif", "heif"),
    b"qt  ": ("video/quicktime", "mov"),
}


def _sniff(data: bytes) -> tuple[str, str] | None:
    if data.startswith(b"%PDF-"):
        return "application/pdf", "pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif", "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", "webp"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm", "webm"
    if data[4:8] == b"ftyp":
        return _FTYP.get(data[8:12], ("video/mp4", "mp4"))
    return None


def _limit(current_user: CurrentUser) -> None:
    check_rate_limit(CONTACT_LIMITER, f"user:{current_user.id}")


@router.post("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(_limit)])
def send_contact(
    current_user: CurrentUser,
    subject: Annotated[str, Form(min_length=3, max_length=150)],
    message: Annotated[str, Form(min_length=10, max_length=5000)],
    topic: Annotated[ContactTopic, Form()] = "question",
    files: Annotated[list[UploadFile], File()] = [],  # noqa: B006 (FastAPI copie la valeur)
) -> None:
    if len(files) > MAX_FILES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{MAX_FILES} fichiers maximum.")
    attachments: list[tuple[str, bytes, str]] = []
    total = 0
    for index, upload in enumerate(files, start=1):
        data = upload.file.read(MAX_ATTACHMENTS_BYTES - total + 1)
        total += len(data)
        if total > MAX_ATTACHMENTS_BYTES:
            raise HTTPException(
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Pièces jointes trop lourdes (15 Mo au total)."
            )
        if not data:
            continue
        detected = _sniff(data)
        if detected is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Formats acceptés : images, PDF et vidéos."
            )
        content_type, extension = detected
        # Nom réécrit : ni double extension ni caractères de contrôle venus du client.
        attachments.append((f"piece-jointe-{index}.{extension}", data, content_type))

    subject, content = contact_email(
        user_id=current_user.id,
        user_email=current_user.email,
        first_name=current_user.first_name,
        topic=topic,
        subject=subject.strip(),
        message=message.strip(),
    )
    # Reply-To : l'équipe répond directement à l'utilisateur depuis sa messagerie.
    send_email(
        to=settings.support_email,
        subject=subject,
        html=content,
        attachments=attachments or None,
        reply_to=current_user.email,
    )
