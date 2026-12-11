"""companies.plan : ajoute l'offre « gratuit » (nouvelle offre par défaut)

Revision ID: c3e5a7b9d1f2
Revises: b2d4f6a8c0e1
Create Date: 2026-12-11 23:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c3e5a7b9d1f2'
down_revision: Union[str, None] = 'b2d4f6a8c0e1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_OLD = sa.Enum('essentiel', 'pro', 'entreprise')
_NEW = sa.Enum('gratuit', 'essentiel', 'pro', 'entreprise')


def upgrade() -> None:
    op.alter_column('companies', 'plan', existing_type=_OLD, type_=_NEW, existing_nullable=False)


def downgrade() -> None:
    op.execute("UPDATE companies SET plan = 'essentiel' WHERE plan = 'gratuit'")
    op.alter_column('companies', 'plan', existing_type=_NEW, type_=_OLD, existing_nullable=False)
