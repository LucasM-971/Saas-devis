"""Historique des e-mails entrants et sortants du devis."""

import sqlalchemy as sa

from alembic import op

revision = "a41b2c3d4e58"
down_revision = "a41b2c3d4e57"


def upgrade():
    op.add_column(
        "quote_replies",
        sa.Column("kind", sa.String(12), nullable=False, server_default="client"),
    )
    op.add_column("quote_replies", sa.Column("message_id", sa.String(500)))
    op.create_index("ix_quote_thread", "quote_replies", ["quote_id", "received_at"])
    # Seules les dates de l'envoi initial et de la dernière relance étaient conservées.
    op.execute("""
        INSERT INTO quote_replies (quote_id, provider_id, kind, sender, subject, body, received_at)
        SELECT q.id, CONCAT('quote:', q.id), 'quote', c.name, 'Envoi du devis',
               'Le texte de cet ancien envoi n’a pas été archivé.', q.sent_at
        FROM quotes q JOIN companies c ON c.id = q.company_id
        WHERE q.sent_at IS NOT NULL AND q.email_status = 'sent'
    """)
    op.execute("""
        INSERT INTO quote_replies (quote_id, provider_id, kind, sender, subject, body, received_at)
        SELECT q.id, CONCAT('reminder:', q.id, ':', q.reminder_count), 'reminder', c.name,
               CONCAT('Relance n° ', q.reminder_count),
               'Seule la date de la dernière relance a été conservée.', q.last_reminder_at
        FROM quotes q JOIN companies c ON c.id = q.company_id
        WHERE q.last_reminder_at IS NOT NULL
    """)


def downgrade():
    op.execute("DELETE FROM quote_replies WHERE kind <> 'client'")
    op.drop_index("ix_quote_thread", table_name="quote_replies")
    op.drop_column("quote_replies", "message_id")
    op.drop_column("quote_replies", "kind")
