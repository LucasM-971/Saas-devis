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
ALLOWED_PREFIXES = ("image/", "video/")
ALLOWED_TYPES = {"application/pdf"}


def _allowed(content_type: str) -> bool:
    return content_type in ALLOWED_TYPES or content_type.startswith(ALLOWED_PREFIXES)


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
    for upload in files:
        content_type = (upload.content_type or "").lower()
        if not _allowed(content_type):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "Formats acceptés : images, PDF et vidéos."
            )
        data = upload.file.read(MAX_ATTACHMENTS_BYTES - total + 1)
        total += len(data)
        if total > MAX_ATTACHMENTS_BYTES:
            raise HTTPException(
                status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Pièces jointes trop lourdes (15 Mo au total)."
            )
        if data:
            attachments.append((upload.filename or "piece-jointe", data, content_type))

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
