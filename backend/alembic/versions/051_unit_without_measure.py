"""Autorise les lignes sans unité de mesure dans le catalogue et les devis."""

import sqlalchemy as sa
from alembic import op

revision = "b51d2e3f4a68"
down_revision = "a41b2c3d4e67"
branch_labels = None
depends_on = None

_TABLES = ("price_items", "quote_lines")
_UNITS = ("m2", "ml", "m3", "unit", "hour", "flat")


def upgrade() -> None:
    for table in _TABLES:
        op.alter_column(
            table, "unit", existing_type=sa.Enum(*_UNITS),
            type_=sa.Enum(*_UNITS, "-"), existing_nullable=False,
        )


def downgrade() -> None:
    for table in _TABLES:
        if op.get_bind().scalar(sa.text(f"SELECT 1 FROM {table} WHERE unit = '-' LIMIT 1")):
            raise RuntimeError(f"Des lignes sans unité sont encore présentes dans {table}")
    for table in _TABLES:
        op.alter_column(
            table, "unit", existing_type=sa.Enum(*_UNITS, "-"),
            type_=sa.Enum(*_UNITS), existing_nullable=False,
        )
