"""Seuils IA par offre et notifications administrateur."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT

from alembic import op

revision = "a41b2c3d4e67"
down_revision = "a41b2c3d4e66"


def upgrade():
    op.create_table(
        "platform_ai_policies",
        sa.Column("plan", sa.String(24), primary_key=True),
        sa.Column("budget_cents", sa.Integer()),
        sa.Column("token_limit", sa.BigInteger()),
        sa.Column("warn_percent", sa.Integer(), nullable=False),
        sa.Column("block", sa.Boolean(), nullable=False),
        sa.Column("margin_alerts", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "platform_ai_recipients",
        sa.Column(
            "user_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("email", sa.String(255), nullable=False),
    )
    op.create_table(
        "platform_ai_deliveries",
        sa.Column(
            "user_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("month", sa.Date(), primary_key=True),
        sa.Column("company_id", sa.BigInteger(), primary_key=True),
        sa.Column("reason", sa.String(40), primary_key=True),
    )
    op.create_index(
        "ix_ai_usage_company_month", "platform_ai_usage", ["company_id", "recorded_at"]
    )


def downgrade():
    op.drop_index("ix_ai_usage_company_month", table_name="platform_ai_usage")
    for name in (
        "platform_ai_deliveries",
        "platform_ai_recipients",
        "platform_ai_policies",
    ):
        op.drop_table(name)
