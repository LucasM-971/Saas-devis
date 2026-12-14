"""invoice_payments : encaissements partiels des factures.

Les factures déjà payées reçoivent un encaissement unique de leur montant net des avoirs,
daté de paid_on (méthode « other »).
"""

import sqlalchemy as sa
from sqlalchemy.dialects import mysql

from alembic import op

revision = "d5f7a0b3c4e6"
down_revision = "c4e6f9a2b3d5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "invoice_payments",
        sa.Column("id", mysql.BIGINT(unsigned=True), autoincrement=True, nullable=False),
        sa.Column("company_id", mysql.BIGINT(unsigned=True), nullable=False),
        sa.Column("invoice_id", mysql.BIGINT(unsigned=True), nullable=False),
        sa.Column("amount", sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column("paid_on", sa.Date(), nullable=False),
        sa.Column(
            "method", sa.Enum("transfer", "check", "cash", "card", "other"), nullable=False
        ),
        sa.Column("note", sa.String(length=255), nullable=True),
        sa.Column("created_by", mysql.BIGINT(unsigned=True), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invoice_id"], ["invoices.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute(
        """
        INSERT INTO invoice_payments (company_id, invoice_id, amount, paid_on, method)
        SELECT i.company_id, i.id,
               i.amount - COALESCE((SELECT SUM(c.amount) FROM invoices c
                                    WHERE c.credited_invoice_id = i.id AND c.kind = 'credit'), 0),
               COALESCE(i.paid_on, i.issued_on), 'other'
        FROM invoices i
        WHERE i.status = 'paid' AND i.kind != 'credit'
          AND i.amount > COALESCE((SELECT SUM(c.amount) FROM invoices c
                                   WHERE c.credited_invoice_id = i.id AND c.kind = 'credit'), 0)
        """
    )


def downgrade() -> None:
    op.drop_table("invoice_payments")
