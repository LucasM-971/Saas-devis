"""Opt-in et suivi des relances de devis."""

import sqlalchemy as sa

from alembic import op

revision = "a41b2c3d4e56"
down_revision = "a41b2c3d4e55"


def upgrade():
    op.add_column(
        "companies",
        sa.Column("quote_reminders", sa.Boolean(), nullable=False, server_default="0"),
    )
    op.add_column("companies", sa.Column("quote_reminder_steps", sa.JSON()))
    op.add_column("quotes", sa.Column("sender_id", sa.BigInteger()))
    op.add_column("quotes", sa.Column("sender_version", sa.Integer()))
    op.add_column("quotes", sa.Column("reminder_to", sa.String(255)))
    op.add_column(
        "quotes",
        sa.Column("reminder_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("quotes", sa.Column("last_reminder_at", sa.DateTime()))
    op.create_index("ix_quotes_reminders", "quotes", ["status", "sent_at"])


def downgrade():
    op.drop_index("ix_quotes_reminders", table_name="quotes")
    for name in (
        "last_reminder_at",
        "reminder_count",
        "reminder_to",
        "sender_version",
        "sender_id",
    ):
        op.drop_column("quotes", name)
    op.drop_column("companies", "quote_reminder_steps")
    op.drop_column("companies", "quote_reminders")
