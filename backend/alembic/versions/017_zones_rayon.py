"""service_zones : zones par rayon (centre + rayon en km)

Revision ID: c5f7a9b1d3e4
Revises: b4e6a8c0d2f3
Create Date: 2026-12-11 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c5f7a9b1d3e4'
down_revision: Union[str, None] = 'b4e6a8c0d2f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('service_zones', sa.Column('latitude', sa.Float(), nullable=True))
    op.add_column('service_zones', sa.Column('longitude', sa.Float(), nullable=True))
    op.add_column('service_zones', sa.Column('radius_km', sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column('service_zones', 'radius_km')
    op.drop_column('service_zones', 'longitude')
    op.drop_column('service_zones', 'latitude')
