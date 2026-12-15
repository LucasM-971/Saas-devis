"""companies.plan : l'offre « entreprise » est fusionnée dans « pro »

Revision ID: a41b2c3d4e55
Revises: a41b2c3d4e54
"""
from alembic import op
import sqlalchemy as sa

revision = "a41b2c3d4e55"
down_revision = "a41b2c3d4e54"

_OLD = sa.Enum('gratuit', 'essentiel', 'pro', 'entreprise')
_NEW = sa.Enum('gratuit', 'essentiel', 'pro')


def upgrade():
    op.execute("UPDATE companies SET plan = 'pro' WHERE plan = 'entreprise'")
    op.alter_column('companies', 'plan', existing_type=_OLD, type_=_NEW, existing_nullable=False)


def downgrade():
    op.alter_column('companies', 'plan', existing_type=_NEW, type_=_OLD, existing_nullable=False)
