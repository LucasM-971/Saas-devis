"""Journal d'activité (sans commit : suit la transaction appelante).

Les membres propriétaires/admins qui ont activé la préférence « activity » reçoivent
un e-mail pour chaque événement, envoyé seulement après le commit de la transaction
(un rollback n'envoie rien) et hors requête.
"""

from sqlalchemy import event, select
from sqlalchemy.orm import Session

from app.email import notifications
from app.models import AuditLog, Company, Membership, User

# Clé de préférence (Réglages › Notifications) et rôles concernés.
ACTIVITY_PREF = "activity"
NOTIFIED_ROLES = ("owner", "admin")
_PENDING_KEY = "pending_activity_emails"


def _display_name(db: Session, user_id: int | None) -> str:
    if user_id is None:
        return "Système"
    user = db.get(User, user_id)
    if user is None:
        return "Système"
    return " ".join(p for p in [user.first_name, user.last_name] if p) or user.email


def _activity_recipients(db: Session, company_id: int, actor_user_id: int | None) -> list[tuple[int, str]]:
    rows = db.execute(
        select(User.id, User.email, User.notification_prefs)
        .join(Membership, Membership.user_id == User.id)
        .where(
            Membership.company_id == company_id,
            Membership.status == "active",
            User.email_verified_at.is_not(None),
            Membership.role.in_(NOTIFIED_ROLES),
            User.is_active.is_(True),
        )
    ).all()
    actor_email = db.get(User, actor_user_id).email if actor_user_id else None
    return [
        (uid, email) for uid, email, prefs in rows
        if isinstance(prefs, dict) and prefs.get(ACTIVITY_PREF) and email != actor_email
    ]


# Enregistre un événement ; `actor` prime sur `actor_user_id`.
def record(
    db: Session,
    *,
    company_id: int,
    type_: str,
    action: str,
    target: str,
    actor: str | None = None,
    actor_user_id: int | None = None,
) -> None:
    actor_name = actor or _display_name(db, actor_user_id)
    db.add(
        AuditLog(
            company_id=company_id,
            actor_user_id=actor_user_id,
            action=f"{type_}.event",
            entity_type=type_,
            meta={
                "type": type_,
                "actor": actor_name,
                "action": action,
                "target": target,
            },
        )
    )
    recipients = _activity_recipients(db, company_id, actor_user_id)
    if not recipients:
        return
    company = db.get(Company, company_id)
    subject, html = notifications.activity_email(
        company_name=company.name if company else "Quottra",
        actor=actor_name, action=action, target=target,
    )
    pending = db.info.setdefault(_PENDING_KEY, [])
    pending.extend((company_id, uid, to, subject, html) for uid, to in recipients)


def _deliver(bind, company_id, uid, to, subject, html):
    with Session(bind) as db:
        if (uid, to) not in _activity_recipients(db, company_id, None):
            return
    notifications.safe_send(to=to, subject=subject, html=html)


@event.listens_for(Session, "after_commit")
def _send_pending(session: Session) -> None:
    for args in session.info.pop(_PENDING_KEY, []):
        notifications._executor.submit(_deliver, session.get_bind(), *args)


@event.listens_for(Session, "after_rollback")
def _drop_pending(session: Session) -> None:
    session.info.pop(_PENDING_KEY, None)
