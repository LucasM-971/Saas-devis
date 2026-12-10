"""companies : essai gratuit de 14 jours et statut de l'abonnement Stripe

Revision ID: e1b3d5f7a9c0
Revises: d0a2c4e6f8b9
Create Date: 2026-12-10 18:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e1b3d5f7a9c0'
down_revision: Union[str, None] = 'd0a2c4e6f8b9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('companies', sa.Column('subscription_status', sa.String(30), nullable=True))
    op.add_column('companies', sa.Column('trial_ends_at', sa.DateTime(), nullable=True))
    # Entreprises existantes : 14 jours d'essai à partir de la migration, pour ne couper
    # l'accès à personne du jour au lendemain. Les abonnés sont resynchronisés par webhook.
    op.execute("UPDATE companies SET trial_ends_at = UTC_TIMESTAMP() + INTERVAL 14 DAY")
    op.execute(
        "UPDATE companies SET subscription_status = 'active' "
        "WHERE stripe_subscription_id IS NOT NULL"
    )


def downgrade() -> None:
    op.drop_column('companies', 'trial_ends_at')
    op.drop_column('companies', 'subscription_status')
