from fastapi import APIRouter, HTTPException, Response, status

from app.services.permissions import document_allowed
from app.api.deps import ActiveMembership, DbSession
from app.models import Conversation, ConversationPhoto
from app.schemas.conversation import ConversationMessageOut, ConversationOut

router = APIRouter(prefix="/api/v1/conversations", tags=["conversations"])


# Transcript lié à un devis ou un prospect de l'entreprise active.
@router.get("/{conversation_id}", response_model=ConversationOut)
def get_conversation(
    conversation_id: int, db: DbSession, membership: ActiveMembership
) -> ConversationOut:
    conversation = db.get(Conversation, conversation_id)
    if conversation is None or conversation.company_id != membership.company_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation introuvable")

    # Le transcript contient les mêmes données personnelles que les photos.
    if not document_allowed(db, membership, "conversation", conversation_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Accès à la conversation requis")
    transcript = conversation.transcript or []
    messages = [
        ConversationMessageOut(
            role=m.get("role", "user"),
            content=m.get("content", ""),
            photoId=str(m["photo_id"]) if m.get("photo_id") else None,
        )
        for m in transcript
        if isinstance(m, dict)
    ]
    return ConversationOut(
        id=str(conversation.id),
        status=conversation.status,
        createdAt=conversation.created_at.isoformat(),
        completedAt=conversation.completed_at.isoformat() if conversation.completed_at else None,
        messages=messages,
        materials=_extracted(conversation, "materials"),
        budget=_extracted(conversation, "budget"),
    )


def _extracted(conversation: Conversation, key: str) -> str | None:
    data = conversation.extracted_data
    value = data.get(key) if isinstance(data, dict) else None
    return str(value) if value else None


# Photo du chantier jointe dans le chat (entreprise active uniquement).
@router.get("/{conversation_id}/photos/{photo_id}")
def get_conversation_photo(
    conversation_id: int, photo_id: int, db: DbSession, membership: ActiveMembership
) -> Response:
    photo = db.get(ConversationPhoto, photo_id)
    if (
        photo is None
        or photo.conversation_id != conversation_id
        or photo.company_id != membership.company_id
        or not document_allowed(db, membership, "conversation", conversation_id)
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Photo introuvable")
    return Response(
        content=photo.data,
        media_type=photo.content_type,
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'inline; filename="photo-{photo.id}.jpg"',
        },
    )
