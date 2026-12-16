"""Synchronisation Resend et réponses aux devis."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT

from alembic import op

revision = "a41b2c3d4e57"
down_revision = "a41b2c3d4e56"


def upgrade():
    op.add_column("quotes", sa.Column("reply_address", sa.String(255), unique=True))
    op.add_column(
        "quotes",
        sa.Column(
            "email_reply_count", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.create_table(
        "quote_inbox",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("domain", sa.String(190), nullable=False),
        sa.Column("checked_at", sa.DateTime(), nullable=False),
    )
    op.create_table(
        "quote_replies",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column(
            "quote_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("quotes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("provider_id", sa.String(64), unique=True, nullable=False),
        sa.Column("sender", sa.String(255), nullable=False),
        sa.Column("subject", sa.String(500), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("received_at", sa.DateTime(), nullable=False),
    )


def downgrade():
    op.drop_table("quote_replies")
    op.drop_table("quote_inbox")
    op.drop_column("quotes", "email_reply_count")
    op.drop_column("quotes", "reply_address")
