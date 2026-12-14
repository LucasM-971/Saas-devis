"""Formulaire de contact : un utilisateur connecté écrit à l'équipe Quottra."""

from typing import Literal

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field

from app.api.deps import CurrentUser
from app.config import settings
from app.core.rate_limit import CONTACT_LIMITER, check_rate_limit
from app.email.notifications import contact_email
from app.email.sender import send_email

router = APIRouter(prefix="/api/v1/contact", tags=["contact"])

ContactTopic = Literal["question", "bug", "facturation", "suggestion", "autre"]


class ContactIn(BaseModel):
    topic: ContactTopic = "question"
    subject: str = Field(min_length=3, max_length=150)
    message: str = Field(min_length=10, max_length=5000)


def _limit(current_user: CurrentUser) -> None:
    check_rate_limit(CONTACT_LIMITER, f"user:{current_user.id}")


@router.post("", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(_limit)])
def send_contact(body: ContactIn, current_user: CurrentUser) -> None:
    subject, content = contact_email(
        user_id=current_user.id,
        user_email=current_user.email,
        first_name=current_user.first_name,
        topic=body.topic,
        subject=body.subject,
        message=body.message,
    )
    # Reply-To : l'équipe répond directement à l'utilisateur depuis sa messagerie.
    send_email(to=settings.support_email, subject=subject, html=content, reply_to=current_user.email)
