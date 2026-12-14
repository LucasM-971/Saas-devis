"""Changement d'adresse e-mail confirmé par code : nouvelle adresse portée par le défi."""

import sqlalchemy as sa
from alembic import op

revision = "b3d5e8f1a2c4"
down_revision = "7e21c94a3f16"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("login_challenges", sa.Column("new_email", sa.String(255), nullable=True))


def downgrade() -> None:
    op.drop_column("login_challenges", "new_email")
