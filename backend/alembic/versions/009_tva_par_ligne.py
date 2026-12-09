"""quote_lines.tax_rate : TVA par ligne

Revision ID: a7d9f1b3c5e6
Revises: f6c8e0a2b3d5
Create Date: 2026-12-02 17:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a7d9f1b3c5e6'
down_revision: Union[str, None] = 'f6c8e0a2b3d5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('quote_lines', sa.Column('tax_rate', sa.Numeric(precision=5, scale=2), nullable=True))


def downgrade() -> None:
    op.drop_column('quote_lines', 'tax_rate')
