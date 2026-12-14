"""Factures récurrentes, adresse client sur la facture, pénalités de retard dans les relances."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "e6a8b1c4d5f7"
down_revision = "d5f7a0b3c4e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column(
        "reminder_penalties", sa.Boolean(), server_default=sa.false(), nullable=False
    ))
    op.create_table(
        "recurring_invoices",
        sa.Column("id", mysql.BIGINT(unsigned=True), autoincrement=True, nullable=False),
        sa.Column("company_id", mysql.BIGINT(unsigned=True), nullable=False),
        sa.Column("label", sa.String(length=200), nullable=False),
        sa.Column("customer_name", sa.String(length=200), nullable=False),
        sa.Column("customer_email", sa.String(length=255), nullable=True),
        sa.Column("customer_address", sa.String(length=255), nullable=True),
        sa.Column("amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("frequency", sa.Enum("monthly", "quarterly", "yearly"), nullable=False),
        sa.Column("next_on", sa.Date(), nullable=False),
        sa.Column("end_on", sa.Date(), nullable=True),
        sa.Column("due_days", sa.Integer(), server_default="30", nullable=False),
        sa.Column("auto_send", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_by", mysql.BIGINT(unsigned=True), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.add_column("invoices", sa.Column("customer_address", sa.String(length=255), nullable=True))
    op.add_column("invoices", sa.Column("recurring_id", mysql.BIGINT(unsigned=True), nullable=True))
    op.create_foreign_key(
        "fk_invoices_recurring", "invoices", "recurring_invoices", ["recurring_id"], ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_invoices_recurring", "invoices", type_="foreignkey")
    op.drop_column("invoices", "recurring_id")
    op.drop_column("invoices", "customer_address")
    op.drop_table("recurring_invoices")
    op.drop_column("companies", "reminder_penalties")
