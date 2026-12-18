"""Journal de trésorerie de la plateforme."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT

from alembic import op

revision = "a41b2c3d4e64"
down_revision = "a41b2c3d4e63"


def upgrade():
    op.create_table(
        "platform_entries",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True),
        sa.Column("booked_on", sa.Date(), nullable=False, index=True),
        sa.Column("kind", sa.String(7), nullable=False),
        sa.Column("category", sa.String(60), nullable=False),
        sa.Column("label", sa.String(160), nullable=False),
        sa.Column("reference", sa.String(100), nullable=False),
        sa.Column("amount_cents", sa.BigInteger(), nullable=False),
        sa.Column("vat_cents", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by", BIGINT(unsigned=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("cancelled_at", sa.DateTime()),
        sa.Column("cancelled_by", BIGINT(unsigned=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
    )


def downgrade():
    op.drop_table("platform_entries")
