"""Programme bêta (amovible) : code Pro 7 jours et retours utilisateurs."""

import sqlalchemy as sa
from sqlalchemy.dialects.mysql import BIGINT, TINYINT

from alembic import op

revision = "c52e3f4a5b79"
down_revision = "b51d2e3f4a68"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "beta_access",
        sa.Column("id", BIGINT(unsigned=True), primary_key=True, autoincrement=True),
        sa.Column("company_id", BIGINT(unsigned=True),
                  sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", BIGINT(unsigned=True),
                  sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("code", sa.String(64)),
        sa.Column("activated_at", sa.DateTime()),
        sa.Column("ends_at", sa.DateTime()),
        sa.Column("previous_plan", sa.String(20)),
        sa.Column("feedback_at", sa.DateTime()),
        sa.Column("rating", TINYINT(unsigned=True)),
        sa.Column("liked", sa.Text()),
        sa.Column("bugs", sa.Text()),
        sa.Column("wishes", sa.Text()),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("company_id", name="uq_beta_access_company"),
    )


def downgrade() -> None:
    op.drop_table("beta_access")
