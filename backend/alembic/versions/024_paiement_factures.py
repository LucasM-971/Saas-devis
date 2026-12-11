"""companies : paramètres de paiement des factures (moyens acceptés, IBAN, lien…)

Revision ID: d4f6a8c0e2b3
Revises: c3e5a7b9d1f2
Create Date: 2026-12-11 23:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd4f6a8c0e2b3'
down_revision: Union[str, None] = 'c3e5a7b9d1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_COLUMNS = (
    ('payment_methods', 80),
    ('bank_holder', 120),
    ('iban', 34),
    ('bic', 11),
    ('check_payable_to', 120),
    ('payment_link_url', 255),
    ('payment_instructions', 255),
)


def upgrade() -> None:
    for name, length in _COLUMNS:
        op.add_column('companies', sa.Column(name, sa.String(length), nullable=True))


def downgrade() -> None:
    for name, _ in reversed(_COLUMNS):
        op.drop_column('companies', name)
