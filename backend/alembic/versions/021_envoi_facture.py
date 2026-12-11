"""invoices : envoi de la facture par e-mail au client

Revision ID: a1c3e5f7b9d2
Revises: f8c0d2e4a6b7
Create Date: 2026-12-11 20:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a1c3e5f7b9d2'
down_revision: Union[str, None] = 'f8c0d2e4a6b7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('invoices', sa.Column('sent_at', sa.DateTime(), nullable=True))
    op.add_column('invoices', sa.Column('sent_to', sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column('invoices', 'sent_to')
    op.drop_column('invoices', 'sent_at')
