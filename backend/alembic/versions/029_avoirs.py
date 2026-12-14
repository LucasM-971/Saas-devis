"""invoices : avoirs (kind credit + facture corrigée)."""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "c4e6f9a2b3d5"
down_revision = "b3d5e8f1a2c4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column(
        "invoices", "kind",
        existing_type=sa.Enum("deposit", "final"),
        type_=sa.Enum("deposit", "final", "credit"),
        existing_nullable=False,
    )
    op.add_column(
        "invoices",
        sa.Column("credited_invoice_id", mysql.BIGINT(unsigned=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_invoices_credited_invoice", "invoices", "invoices",
        ["credited_invoice_id"], ["id"], ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("fk_invoices_credited_invoice", "invoices", type_="foreignkey")
    op.drop_column("invoices", "credited_invoice_id")
    op.execute("DELETE FROM invoices WHERE kind = 'credit'")
    op.alter_column(
        "invoices", "kind",
        existing_type=sa.Enum("deposit", "final", "credit"),
        type_=sa.Enum("deposit", "final"),
        existing_nullable=False,
    )
