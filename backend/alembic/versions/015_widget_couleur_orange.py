"""widget_settings.primary_color : ancien bleu par défaut -> orange de la marque

Revision ID: a3d5f7b9c1e2
Revises: f2c4e6a8b0d1
Create Date: 2026-12-10 21:00:00.000000
"""
from typing import Sequence, Union

from alembic import op


revision: str = 'a3d5f7b9c1e2'
down_revision: Union[str, None] = 'f2c4e6a8b0d1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "UPDATE widget_settings SET primary_color = '#EA580C' "
        "WHERE UPPER(primary_color) = '#2563EB' OR primary_color IS NULL OR primary_color = ''"
    )
    op.execute("ALTER TABLE widget_settings ALTER primary_color SET DEFAULT '#EA580C'")


def downgrade() -> None:
    # Irréversible proprement : on ne sait plus qui avait choisi le bleu volontairement.
    op.execute("ALTER TABLE widget_settings ALTER primary_color SET DEFAULT '#2563EB'")
