"""Empreintes des liens client et archivage des documents commerciaux."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = "f6cae7239831"
down_revision = "e5a7c9f1b3d4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("quotes", sa.Column("public_token_hash", sa.String(64)))
    op.add_column("quotes", sa.Column("public_token_expires_at", sa.DateTime()))
    op.add_column("quotes", sa.Column("public_decision_hash", sa.String(64)))
    op.add_column("quotes", sa.Column("public_decision_expires_at", sa.DateTime()))
    op.add_column("quotes", sa.Column("accepted_pdf", MEDIUMBLOB()))
    op.add_column("invoices", sa.Column("document_pdf", MEDIUMBLOB()))
    op.add_column("invoices", sa.Column("document_snapshot", sa.JSON()))
    # Les anciens liens encore actifs restent reconnaissables sans conserver leurs secrets.
    op.execute("""
        UPDATE quotes
        SET public_token_hash = SHA2(public_token, 256),
            public_token_expires_at = LEAST(
                DATE_ADD(COALESCE(sent_at, created_at), INTERVAL 30 DAY),
                DATE_ADD(COALESCE(valid_until, DATE_ADD(DATE(created_at), INTERVAL 30 DAY)), INTERVAL 1 DAY)
            )
        WHERE status = 'sent' AND public_token IS NOT NULL
    """)
    op.create_unique_constraint("uq_quotes_public_token_hash", "quotes", ["public_token_hash"])
    # Colonne conservée vide pour la compatibilité avec l'image précédente.
    op.execute("UPDATE quotes SET public_token = NULL WHERE public_token IS NOT NULL")


def downgrade() -> None:
    op.drop_constraint("uq_quotes_public_token_hash", "quotes", type_="unique")
    for column in (
        "accepted_pdf", "public_decision_expires_at", "public_decision_hash",
        "public_token_expires_at", "public_token_hash",
    ):
        op.drop_column("quotes", column)
    op.drop_column("invoices", "document_snapshot")
    op.drop_column("invoices", "document_pdf")
