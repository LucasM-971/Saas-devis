"""Consommation IA par entreprise et cours de change."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT

from alembic import op

revision = "a41b2c3d4e66"
down_revision = "a41b2c3d4e65"


def upgrade():
    op.create_table(
        "platform_usd_rates",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("usd_per_euro", sa.Numeric(12, 6), nullable=False),
    )
    op.create_table(
        "platform_ai_usage",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column("company_id", sa.BigInteger(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(), nullable=False),
        sa.Column("feature", sa.String(60), nullable=False),
        sa.Column("provider", sa.String(24), nullable=False),
        sa.Column("model", sa.String(160), nullable=False),
        sa.Column("measured", sa.Boolean(), nullable=False),
        *(
            sa.Column(key, sa.Integer(), nullable=False)
            for key in ("input_tokens", "output_tokens", "cache_read", "cache_write")
        ),
        sa.Column("cost_usd", sa.Numeric(20, 12)),
        sa.Column("cost_eur", sa.Numeric(20, 12)),
        sa.Column("fx_day", sa.Date()),
    )
    op.create_index(
        "ix_ai_usage_period", "platform_ai_usage", ["recorded_at", "company_id"]
    )


def downgrade():
    op.drop_table("platform_ai_usage")
    op.drop_table("platform_usd_rates")
