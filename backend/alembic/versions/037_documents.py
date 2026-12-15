"""Délégation par dossier et adhésion."""
import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT
from alembic import op

revision = "a41b2c3d4e54"
down_revision = "a41b2c3d4e53"


def upgrade():
    op.create_table(
        "document_grants",
        sa.Column("membership_id", BIGINT(unsigned=True), sa.ForeignKey("memberships.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("kind", sa.String(16), primary_key=True),
        sa.Column("document_id", BIGINT(unsigned=True), primary_key=True),
        sa.Column("company_id", BIGINT(unsigned=True), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
    )


def downgrade():
    op.drop_table("document_grants")
