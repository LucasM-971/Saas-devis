"""devis : adresses, validité, délais, paiement ; users : verrouillage

Revision ID: f6c8e0a2b3d5
Revises: e5b7d9f1a2c4
Create Date: 2026-12-02 15:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f6c8e0a2b3d5'
down_revision: Union[str, None] = 'e5b7d9f1a2c4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('quotes', sa.Column('customer_address', sa.String(length=255), nullable=True))
    op.add_column('quotes', sa.Column('site_address', sa.String(length=255), nullable=True))
    op.add_column('quotes', sa.Column('valid_until', sa.Date(), nullable=True))
    op.add_column('quotes', sa.Column('execution_delay', sa.String(length=160), nullable=True))
    op.add_column('quotes', sa.Column('payment_terms', sa.String(length=255), nullable=True))
    op.add_column('users', sa.Column('failed_logins', sa.Integer(), nullable=False, server_default='0'))
    op.add_column('users', sa.Column('locked_until', sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column('users', 'locked_until')
    op.drop_column('users', 'failed_logins')
    for col in ('payment_terms', 'execution_delay', 'valid_until', 'site_address', 'customer_address'):
        op.drop_column('quotes', col)
