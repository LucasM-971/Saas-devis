"""Les anciens liens sans version deviennent invalides."""
import sqlalchemy as sa
from alembic import op

revision = "a41b2c3d4e51"
down_revision = "f7b9c2d5e6a8"


def upgrade():
    op.add_column("users", sa.Column("recovery_version", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("password_reset_tokens", sa.Column("recovery_version", sa.Integer(), nullable=True))


def downgrade():
    op.execute("DELETE FROM password_reset_tokens")
    op.drop_column("password_reset_tokens", "recovery_version")
    op.drop_column("users", "recovery_version")
