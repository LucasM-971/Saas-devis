"""companies : identifiants client et abonnement Stripe

Revision ID: d0a2c4e6f8b9
Revises: c9f1b3d5e7a8
Create Date: 2026-12-10 14:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd0a2c4e6f8b9'
down_revision: Union[str, None] = 'c9f1b3d5e7a8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('companies', sa.Column('stripe_customer_id', sa.String(255), nullable=True))
    op.add_column('companies', sa.Column('stripe_subscription_id', sa.String(255), nullable=True))
    op.create_unique_constraint('uq_companies_stripe_customer_id', 'companies', ['stripe_customer_id'])
    op.create_unique_constraint('uq_companies_stripe_subscription_id', 'companies', ['stripe_subscription_id'])


def downgrade() -> None:
    op.drop_constraint('uq_companies_stripe_subscription_id', 'companies', type_='unique')
    op.drop_constraint('uq_companies_stripe_customer_id', 'companies', type_='unique')
    op.drop_column('companies', 'stripe_subscription_id')
    op.drop_column('companies', 'stripe_customer_id')
