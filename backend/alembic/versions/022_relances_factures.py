"""relances automatiques des factures en retard

Revision ID: b2d4f6a8c0e1
Revises: a1c3e5f7b9d2
Create Date: 2026-12-11 21:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b2d4f6a8c0e1'
down_revision: Union[str, None] = 'a1c3e5f7b9d2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'companies',
        sa.Column('invoice_reminders', sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.add_column(
        'invoices',
        sa.Column('reminder_count', sa.Integer(), nullable=False, server_default='0'),
    )
    op.add_column('invoices', sa.Column('last_reminder_at', sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column('invoices', 'last_reminder_at')
    op.drop_column('invoices', 'reminder_count')
    op.drop_column('companies', 'invoice_reminders')
