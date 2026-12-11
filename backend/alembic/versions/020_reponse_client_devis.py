"""quotes : lien public d'acceptation / refus par le client

Revision ID: f8c0d2e4a6b7
Revises: e7b9c1d3f5a6
Create Date: 2026-12-11 18:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f8c0d2e4a6b7'
down_revision: Union[str, None] = 'e7b9c1d3f5a6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('quotes', sa.Column('public_token_hash', sa.CHAR(length=64), nullable=True))
    op.add_column('quotes', sa.Column('customer_decision_at', sa.DateTime(), nullable=True))
    op.add_column('quotes', sa.Column('customer_decision_ip', sa.String(length=45), nullable=True))
    op.add_column(
        'quotes', sa.Column('customer_decision_user_agent', sa.String(length=255), nullable=True)
    )
    op.add_column('quotes', sa.Column('customer_rejection_reason', sa.Text(), nullable=True))
    op.create_unique_constraint('uq_quotes_public_token_hash', 'quotes', ['public_token_hash'])


def downgrade() -> None:
    op.drop_constraint('uq_quotes_public_token_hash', 'quotes', type_='unique')
    for col in (
        'customer_rejection_reason', 'customer_decision_user_agent',
        'customer_decision_ip', 'customer_decision_at', 'public_token_hash',
    ):
        op.drop_column('quotes', col)
