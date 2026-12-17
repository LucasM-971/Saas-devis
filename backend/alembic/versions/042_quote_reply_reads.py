"""Dernier e-mail client consulté par membre et par devis."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT

from alembic import op

revision = "a41b2c3d4e59"
down_revision = "a41b2c3d4e58"


def upgrade():
    op.create_table(
        "quote_reply_reads",
        sa.Column(
            "membership_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("memberships.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "quote_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("quotes.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("last_reply_id", BIGINT(unsigned=True), nullable=False),
    )
    op.create_index(
        "ix_reply_notifications", "quote_replies", ["quote_id", "kind", "id"]
    )


def downgrade():
    op.drop_index("ix_reply_notifications", table_name="quote_replies")
    op.drop_table("quote_reply_reads")
