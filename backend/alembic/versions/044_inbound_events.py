import sqlalchemy as sa

from alembic import op

revision = "a41b2c3d4e61"
down_revision = "a41b2c3d4e60"


def upgrade():
    op.create_table("inbound_events", sa.Column("id", sa.String(36), primary_key=True))


def downgrade():
    op.drop_table("inbound_events")
