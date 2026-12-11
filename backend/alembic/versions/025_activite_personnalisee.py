"""Ajoute l’activité personnalisée des entreprises."""

import sqlalchemy as sa
from alembic import op

revision = "e5a7c9f1b3d4"
down_revision = "d4f6a8c0e2b3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("custom_activity", sa.String(120), nullable=True))


def downgrade() -> None:
    op.drop_column("companies", "custom_activity")
