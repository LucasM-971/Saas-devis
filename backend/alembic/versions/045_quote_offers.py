"""Coûts internes et offres facultatives des devis."""
import sqlalchemy as sa

from alembic import op

revision = "a41b2c3d4e62"
down_revision = "a41b2c3d4e61"


def upgrade():
    for name in ("materials_cost", "labor_cost"):
        op.add_column("quotes", sa.Column(name, sa.Numeric(12, 2)))
    op.add_column("quotes", sa.Column("offers", sa.JSON()))
    op.add_column("quotes", sa.Column("selected_offer", sa.String(12)))


def downgrade():
    for name in ("selected_offer", "offers", "labor_cost", "materials_cost"):
        op.drop_column("quotes", name)
