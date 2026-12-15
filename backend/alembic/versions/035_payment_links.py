"""Révoquer les liens historiques sans modifier les PDF archivés."""
import sqlalchemy as sa
from alembic import op

revision = "a41b2c3d4e52"
down_revision = "a41b2c3d4e51"

columns = {
    "payment_expires_at": sa.DateTime(),
    "payment_revoked_at": sa.DateTime(),
    "checkout_key": sa.String(64),
    "checkout_cents": sa.BigInteger(),
    "checkout_session_id": sa.String(255),
    "checkout_created_at": sa.DateTime(),
}


def upgrade():
    for name, kind in columns.items():
        op.add_column("invoices", sa.Column(name, kind, nullable=True))
    op.execute("UPDATE invoices SET payment_token=NULL WHERE payment_token IS NOT NULL")
    op.execute("""UPDATE invoices SET document_snapshot=JSON_SET(document_snapshot, '$.payment_link', NULL)
                  WHERE JSON_UNQUOTE(JSON_EXTRACT(document_snapshot, '$.payment_link')) LIKE '%/payer/%'""")


def downgrade():
    op.execute("UPDATE invoices SET payment_token=NULL WHERE payment_token IS NOT NULL")
    for name in columns:
        op.drop_column("invoices", name)
