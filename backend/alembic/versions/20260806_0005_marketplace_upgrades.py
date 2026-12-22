"""Add privacy, notification, review, and offer expiry fields."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20260806_0005"
down_revision: str | None = "20260806_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE offerstatus ADD VALUE IF NOT EXISTS 'expired'")
    for name in ("avatar_visibility", "bio_visibility", "major_visibility", "school_year_visibility"):
        op.add_column("users", sa.Column(name, sa.String(10), server_default="public", nullable=False))
    for name in ("notify_messages", "notify_offers", "notify_reviews", "notify_saved_searches", "notify_browser"):
        op.add_column("users", sa.Column(name, sa.Boolean(), server_default=sa.true(), nullable=False))
    for name in ("communication", "accuracy", "reliability"):
        op.add_column("ratings", sa.Column(name, sa.Integer(), nullable=True))
    op.add_column("offers", sa.Column("expires_at", sa.DateTime(), nullable=True))
    op.create_index("ix_offers_expires_at", "offers", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_offers_expires_at", table_name="offers")
    op.drop_column("offers", "expires_at")
    for name in ("reliability", "accuracy", "communication"):
        op.drop_column("ratings", name)
    for name in ("notify_browser", "notify_saved_searches", "notify_reviews", "notify_offers", "notify_messages"):
        op.drop_column("users", name)
    for name in ("school_year_visibility", "major_visibility", "bio_visibility", "avatar_visibility"):
        op.drop_column("users", name)
