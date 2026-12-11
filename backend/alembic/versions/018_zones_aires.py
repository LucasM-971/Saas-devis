"""service_zones : zones saisies à la main (commune, département, pays)

Revision ID: d6a8b0c2e4f5
Revises: c5f7a9b1d3e4
Create Date: 2026-12-11 13:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd6a8b0c2e4f5'
down_revision: Union[str, None] = 'c5f7a9b1d3e4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('service_zones', sa.Column('area_type', sa.String(length=20), nullable=True))
    op.add_column('service_zones', sa.Column('area_code', sa.String(length=10), nullable=True))


def downgrade() -> None:
    op.drop_column('service_zones', 'area_code')
    op.drop_column('service_zones', 'area_type')
