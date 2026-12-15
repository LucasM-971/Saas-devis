"""Ne pas attribuer implicitement les anciens envois."""
import sqlalchemy as sa
from alembic import op

revision = "a41b2c3d4e53"
down_revision = "a41b2c3d4e52"


def upgrade():
    for table in ("invoices", "recurring_invoices"):
        op.add_column(table, sa.Column("sender_id", sa.BigInteger(), nullable=True))
        op.add_column(table, sa.Column("sender_version", sa.Integer(), nullable=True))


def downgrade():
    for table in ("invoices", "recurring_invoices"):
        op.drop_column(table, "sender_version")
        op.drop_column(table, "sender_id")
