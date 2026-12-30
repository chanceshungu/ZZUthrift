"""Remember when a sign-in last confirmed an emailed code, for big admin actions."""

import sqlalchemy as sa

from alembic import op

revision = "20261230_0011"
down_revision = "20261229_0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Additive, so revision 0010 of the app still runs on this schema.
    op.add_column("auth_sessions", sa.Column("confirmed_at", sa.DateTime(), nullable=True))
    # Admin sign-ins are short now. End the 30-day ones made before this.
    op.execute("UPDATE auth_sessions SET revoked = true WHERE user_id IN (SELECT id FROM users WHERE is_admin)")


def downgrade() -> None:
    op.drop_column("auth_sessions", "confirmed_at")
