"""Store shared fixed-window request limits in SQL rather than per-process memory."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261027_0006"
down_revision: str | None = "20260806_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rate_limit_counters",
        sa.Column("key_hash", sa.String(64), nullable=False),
        sa.Column("window_id", sa.Integer(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("last_used_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("key_hash"),
    )
    op.add_column("users", sa.Column("email_verified_at", sa.DateTime(), nullable=True))
    # Legacy accounts with an issued session have already proven email ownership.
    op.execute(
        "UPDATE users SET email_verified_at = created_at "
        "WHERE EXISTS (SELECT 1 FROM auth_sessions "
        "WHERE auth_sessions.user_id = users.id)"
    )


def downgrade() -> None:
    op.drop_column("users", "email_verified_at")
    op.drop_table("rate_limit_counters")
