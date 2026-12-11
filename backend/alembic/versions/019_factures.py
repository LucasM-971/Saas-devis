"""invoices : factures rattachées aux devis (acompte / solde)

Revision ID: e7b9c1d3f5a6
Revises: d6a8b0c2e4f5
Create Date: 2026-12-11 16:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql


revision: str = 'e7b9c1d3f5a6'
down_revision: Union[str, None] = 'd6a8b0c2e4f5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'invoices',
        sa.Column('id', mysql.BIGINT(unsigned=True), autoincrement=True, nullable=False),
        sa.Column('company_id', mysql.BIGINT(unsigned=True), nullable=False),
        sa.Column('quote_id', mysql.BIGINT(unsigned=True), nullable=True),
        sa.Column('reference', sa.String(length=40), nullable=False),
        sa.Column('customer_name', sa.String(length=200), nullable=True),
        sa.Column('kind', sa.Enum('deposit', 'final'), nullable=False),
        sa.Column('status', sa.Enum('issued', 'paid', 'cancelled'), nullable=False),
        sa.Column('amount', sa.Numeric(precision=12, scale=2), nullable=False),
        sa.Column('issued_on', sa.Date(), nullable=False),
        sa.Column('due_on', sa.Date(), nullable=True),
        sa.Column('paid_on', sa.Date(), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_by', mysql.BIGINT(unsigned=True), nullable=True),
        sa.Column('created_at', sa.DateTime(), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['company_id'], ['companies.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['quote_id'], ['quotes.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('company_id', 'reference', name='uq_invoices_reference'),
    )


def downgrade() -> None:
    op.drop_table('invoices')
