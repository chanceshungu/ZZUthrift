"""Record eligibility and terms acceptance, and audit moderation actions."""

import sqlalchemy as sa

from alembic import op

revision = "20261222_0008"
down_revision = "20261216_0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("terms_version", sa.String(32), nullable=True))
    for name in ("terms_accepted_at", "age_confirmed_at", "suspended_at", "anonymized_at"):
        op.add_column("users", sa.Column(name, sa.DateTime(), nullable=True))
    op.create_table(
        "moderation_actions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("admin_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("action", sa.String(30), nullable=False),
        sa.Column("target_id", sa.Integer(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.execute("UPDATE auth_sessions SET revoked = true")


def downgrade() -> None:
    raise RuntimeError("Preserve consent and moderation records before rolling back this migration")
