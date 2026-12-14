"""Paiement des factures par carte via Stripe Connect.

companies : compte Stripe Connect de l'artisan. invoices : jeton du lien de paiement public.
invoice_payments : PaymentIntent Stripe (unique : un webhook rejoué n'encaisse pas deux fois).
"""

import sqlalchemy as sa

from alembic import op

revision = "f7b9c2d5e6a8"
down_revision = "e6a8b1c4d5f7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("stripe_connect_account_id", sa.String(length=255), nullable=True))
    op.add_column("companies", sa.Column(
        "stripe_connect_ready", sa.Boolean(), server_default=sa.false(), nullable=False
    ))
    op.create_unique_constraint("uq_companies_stripe_connect", "companies", ["stripe_connect_account_id"])
    op.add_column("invoices", sa.Column("payment_token", sa.String(length=64), nullable=True))
    op.create_unique_constraint("uq_invoices_payment_token", "invoices", ["payment_token"])
    op.add_column("invoice_payments", sa.Column("stripe_payment_intent", sa.String(length=255), nullable=True))
    op.create_unique_constraint(
        "uq_invoice_payments_stripe", "invoice_payments", ["stripe_payment_intent"]
    )


def downgrade() -> None:
    op.drop_constraint("uq_invoice_payments_stripe", "invoice_payments", type_="unique")
    op.drop_column("invoice_payments", "stripe_payment_intent")
    op.drop_constraint("uq_invoices_payment_token", "invoices", type_="unique")
    op.drop_column("invoices", "payment_token")
    op.drop_constraint("uq_companies_stripe_connect", "companies", type_="unique")
    op.drop_column("companies", "stripe_connect_ready")
    op.drop_column("companies", "stripe_connect_account_id")
