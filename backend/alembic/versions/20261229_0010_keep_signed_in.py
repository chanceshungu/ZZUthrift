"""Let people choose to stay signed in, and survive a lost sign-in refresh."""

import sqlalchemy as sa

from alembic import op

revision = "20261229_0010"
down_revision = "20261222_0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Every change is additive, so revision 0009 of the app still runs on this schema.
    op.add_column("auth_sessions", sa.Column("previous_token_hash", sa.String(64), nullable=True))
    op.create_index("ix_auth_sessions_previous_token_hash", "auth_sessions", ["previous_token_hash"])
    op.add_column("auth_sessions", sa.Column("remember", sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    op.drop_column("auth_sessions", "remember")
    op.drop_index("ix_auth_sessions_previous_token_hash", table_name="auth_sessions")
    op.drop_column("auth_sessions", "previous_token_hash")
