"""Historique privé des échanges avec l'assistant interne."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT, MEDIUMTEXT

from alembic import op

revision = "a41b2c3d4e63"
down_revision = "a41b2c3d4e62"


def upgrade():
    op.create_table(
        "assistant_threads",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column(
            "membership_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("memberships.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index(
        "ix_assistant_history", "assistant_threads", ["membership_id", "updated_at"]
    )
    op.create_table(
        "assistant_turns",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column(
            "thread_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("assistant_threads.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("payload", MEDIUMTEXT(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_assistant_turns", "assistant_turns", ["thread_id", "id"])


def downgrade():
    op.drop_table("assistant_turns")
    op.drop_table("assistant_threads")
