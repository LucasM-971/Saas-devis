"""companies.plan : free/premium -> essentiel/pro/entreprise

Revision ID: c9f1b3d5e7a8
Revises: b8e0a2c4d6f7
Create Date: 2026-12-10 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c9f1b3d5e7a8'
down_revision: Union[str, None] = 'b8e0a2c4d6f7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_ALL = sa.Enum('free', 'premium', 'essentiel', 'pro', 'entreprise')


def upgrade() -> None:
    op.alter_column('companies', 'plan', existing_type=sa.Enum('free', 'premium'), type_=_ALL, existing_nullable=False)
    op.execute("UPDATE companies SET plan = 'essentiel' WHERE plan = 'free'")
    op.execute("UPDATE companies SET plan = 'pro' WHERE plan = 'premium'")
    op.alter_column('companies', 'plan', existing_type=_ALL, type_=sa.Enum('essentiel', 'pro', 'entreprise'), existing_nullable=False)


def downgrade() -> None:
    op.alter_column('companies', 'plan', existing_type=sa.Enum('essentiel', 'pro', 'entreprise'), type_=_ALL, existing_nullable=False)
    op.execute("UPDATE companies SET plan = 'free' WHERE plan = 'essentiel'")
    op.execute("UPDATE companies SET plan = 'premium' WHERE plan IN ('pro', 'entreprise')")
    op.alter_column('companies', 'plan', existing_type=_ALL, type_=sa.Enum('free', 'premium'), existing_nullable=False)
