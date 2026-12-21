"""Durées de conservation (RGPD art. 5.1.e) et purge automatique.

À lancer chaque jour : `python -m scripts.purge_donnees` (cron ou tâche planifiée).
Les durées sont reprises dans la politique de confidentialité
(dashboard/src/pages/legal/LegalPages.tsx) : modifier les deux ensemble.
"""

from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.models import (
    AuditLog,
    AuthSession,
    Conversation,
    EmailVerificationToken,
    Invitation,
    Lead,
    LoginChallenge,
    PasswordResetToken,
    Quote,
    RateLimitBucket,
    StripeEvent,
)

# Conversation sans suite (ni prospect ni devis) : 30 jours.
ABANDONED_CONVERSATION = timedelta(days=30)
# Prospects, conversations et devis non acceptés : 3 ans (référentiel CNIL gestion commerciale).
PROSPECT = timedelta(days=3 * 365)
# Devis accepté = pièce commerciale : 10 ans (C. com. L123-22).
ACCEPTED_QUOTE = timedelta(days=10 * 365)
# Journal d'audit : 12 mois (recommandation CNIL sur la journalisation).
AUDIT_LOG = timedelta(days=365)
# Invitations clôturées et jetons expirés : 30 jours.
TOKENS = timedelta(days=30)


@dataclass
class PurgeReport:
    counts: dict[str, int] = field(default_factory=dict)


def purge(db: Session, now: datetime | None = None) -> PurgeReport:
    now = now or datetime.now(timezone.utc).replace(tzinfo=None)
    report = PurgeReport()

    def run(name: str, stmt) -> None:
        report.counts[name] = db.execute(stmt.execution_options(synchronize_session=False)).rowcount

    run("quotes_acceptes", delete(Quote).where(
        Quote.status == "accepted", Quote.updated_at < now - ACCEPTED_QUOTE))
    run("quotes", delete(Quote).where(
        Quote.status != "accepted", Quote.updated_at < now - PROSPECT))
    run("leads", delete(Lead).where(Lead.created_at < now - PROSPECT))

    linked = select(Lead.conversation_id).where(Lead.conversation_id.is_not(None))
    quoted = select(Quote.conversation_id).where(Quote.conversation_id.is_not(None))
    last_seen = Conversation.last_activity_at
    run("conversations_abandonnees", delete(Conversation).where(
        or_(last_seen < now - ABANDONED_CONVERSATION,
            last_seen.is_(None) & (Conversation.created_at < now - ABANDONED_CONVERSATION)),
        Conversation.id.not_in(linked),
        Conversation.id.not_in(quoted),
    ))
    # Après trois ans, les FK SET NULL détachent devis et prospects.
    # Les photos suivent la conversation par cascade, même pour un devis accepté.
    run("conversations", delete(Conversation).where(
        or_(last_seen < now - PROSPECT,
            last_seen.is_(None) & (Conversation.created_at < now - PROSPECT)),
    ))

    run("audit_logs", delete(AuditLog).where(AuditLog.created_at < now - AUDIT_LOG))
    run("invitations", delete(Invitation).where(
        Invitation.status != "pending", Invitation.created_at < now - TOKENS))
    run("invitations_expirees", delete(Invitation).where(Invitation.expires_at < now - TOKENS))
    for model, name in ((PasswordResetToken, "reset_tokens"), (EmailVerificationToken, "email_tokens")):
        run(name, delete(model).where(or_(model.expires_at < now, model.used_at.is_not(None))))
    run("defis_a2f", delete(LoginChallenge).where(
        or_(LoginChallenge.expires_at < now, LoginChallenge.used_at.is_not(None))
    ))
    run("sessions_expirees", delete(AuthSession).where(AuthSession.expires_at < now))
    run("limites_expirees", delete(RateLimitBucket).where(RateLimitBucket.expires_at < now))
    run("evenements_stripe", delete(StripeEvent).where(StripeEvent.received_at < now - timedelta(days=90)))

    db.commit()
    return report
