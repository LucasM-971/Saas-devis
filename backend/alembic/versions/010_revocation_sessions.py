"""users.token_version : révocation des sessions

Revision ID: b8e0a2c4d6f7
Revises: a7d9f1b3c5e6
Create Date: 2026-12-02 18:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b8e0a2c4d6f7'
down_revision: Union[str, None] = 'a7d9f1b3c5e6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('token_version', sa.Integer(), nullable=False, server_default='0'))


def downgrade() -> None:
    op.drop_column('users', 'token_version')
