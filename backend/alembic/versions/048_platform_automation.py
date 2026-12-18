"""Coûts, objectifs, historique des abonnements et justificatifs."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT, MEDIUMBLOB

from alembic import op

revision = "a41b2c3d4e65"
down_revision = "a41b2c3d4e64"


def upgrade():
    op.add_column("platform_entries", sa.Column("company_id", BIGINT(unsigned=True)))
    op.create_foreign_key(
        "fk_entry_company",
        "platform_entries",
        "companies",
        ["company_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "platform_entries",
        sa.Column("source", sa.String(12), nullable=False, server_default="manual"),
    )
    op.add_column("platform_entries", sa.Column("external_key", sa.String(160)))
    op.create_unique_constraint("uq_entry_key", "platform_entries", ["external_key"])
    op.add_column("platform_entries", sa.Column("receipt", sa.String(180)))
    op.add_column("platform_entries", sa.Column("receipt_data", MEDIUMBLOB()))
    op.create_table(
        "platform_cost_rules",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column("label", sa.String(160), nullable=False),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("vat_cents", sa.BigInteger(), nullable=False),
        sa.Column(
            "company_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("companies.id", ondelete="SET NULL"),
        ),
        sa.Column(
            "created_by",
            BIGINT(unsigned=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("start", sa.Date(), nullable=False),
        sa.Column("end", sa.Date()),
        sa.Column("stopped", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "platform_finance_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("goal", sa.BigInteger(), nullable=False),
        sa.Column("opening", sa.BigInteger(), nullable=False),
    )
    op.create_table(
        "platform_subscription_changes",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column(
            "company_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("companies.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("observed_at", sa.DateTime(), nullable=False, index=True),
        sa.Column("paying", sa.Boolean(), nullable=False),
    )
    op.execute("""INSERT INTO platform_subscription_changes (company_id, observed_at, paying)
        SELECT id, UTC_TIMESTAMP(), 1 FROM companies WHERE subscription_status='active'""")


def downgrade():
    for table in (
        "platform_subscription_changes",
        "platform_finance_settings",
        "platform_cost_rules",
    ):
        op.drop_table(table)
    op.drop_constraint("fk_entry_company", "platform_entries", type_="foreignkey")
    op.drop_index("uq_entry_key", table_name="platform_entries")
    for field in ("receipt_data", "receipt", "external_key", "source", "company_id"):
        op.drop_column("platform_entries", field)
