import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT

from alembic import op

revision = "a41b2c3d4e60"
down_revision = "a41b2c3d4e59"


def upgrade():
    op.create_table(
        "push_devices",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column(
            "user_id",
            BIGINT(unsigned=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("subscription", sa.Text(), nullable=False),
    )


def downgrade():
    op.drop_table("push_devices")
