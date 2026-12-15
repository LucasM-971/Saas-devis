"""Chiffrement de l'IBAN et du BIC en base (Fernet, voir app.core.field_crypto).

Colonnes élargies à 255 (un jeton chiffré dépasse 34 caractères), puis chiffrement
des valeurs existantes. Le downgrade les remet en clair.
"""

import sqlalchemy as sa

from alembic import op
from app.core.field_crypto import decrypt_value, encrypt_value

revision = "0c9e2a4b6d81"
down_revision = "f7b9c2d5e6a8"
branch_labels = None
depends_on = None


def _rewrite(transform) -> None:
    conn = op.get_bind()
    rows = conn.execute(sa.text(
        "SELECT id, iban, bic FROM companies WHERE iban IS NOT NULL OR bic IS NOT NULL"
    )).all()
    for row in rows:
        conn.execute(
            sa.text("UPDATE companies SET iban = :iban, bic = :bic WHERE id = :id"),
            {"id": row.id, "iban": transform(row.iban), "bic": transform(row.bic)},
        )


def upgrade() -> None:
    op.alter_column("companies", "iban", existing_type=sa.String(34), type_=sa.String(255), existing_nullable=True)
    op.alter_column("companies", "bic", existing_type=sa.String(11), type_=sa.String(255), existing_nullable=True)
    _rewrite(encrypt_value)


def downgrade() -> None:
    _rewrite(decrypt_value)
    op.alter_column("companies", "iban", existing_type=sa.String(255), type_=sa.String(34), existing_nullable=True)
    op.alter_column("companies", "bic", existing_type=sa.String(255), type_=sa.String(11), existing_nullable=True)
