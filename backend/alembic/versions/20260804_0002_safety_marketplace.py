"""Add marketplace structure, trust tools, alerts, offers, and event measurement."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20260804_0002"
down_revision: str | None = "20260729_0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    condition = sa.Enum("new", "like_new", "good", "fair", name="itemcondition")
    condition.create(op.get_bind(), checkfirst=True)
    op.add_column(
        "users", sa.Column("login_code_attempts", sa.Integer(), server_default="0", nullable=False)
    )
    op.add_column(
        "users", sa.Column("is_admin", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.add_column(
        "listings",
        sa.Column(
            "condition",
            condition,
            nullable=True,
        ),
    )
    op.add_column("listings", sa.Column("size", sa.String(40), nullable=True))
    op.add_column("listings", sa.Column("course_code", sa.String(40), nullable=True))
    op.add_column("listings", sa.Column("isbn", sa.String(20), nullable=True))
    op.add_column("listings", sa.Column("brand", sa.String(80), nullable=True))
    op.add_column("listings", sa.Column("pickup_area", sa.String(120), nullable=True))
    op.add_column(
        "listings", sa.Column("negotiable", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.add_column("listings", sa.Column("deleted_at", sa.DateTime(), nullable=True))
    for column in ("course_code", "isbn", "brand", "deleted_at"):
        op.create_index(f"ix_listings_{column}", "listings", [column])

    op.create_table(
        "blocks",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("blocker_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("blocked_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.UniqueConstraint("blocker_id", "blocked_id"),
    )
    op.create_index("ix_blocks_blocker_id", "blocks", ["blocker_id"])
    op.create_index("ix_blocks_blocked_id", "blocks", ["blocked_id"])
    op.create_table(
        "reports",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("reporter_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("target_type", sa.String(20), nullable=False),
        sa.Column("target_id", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(80), nullable=False),
        sa.Column("details", sa.Text(), nullable=False),
        sa.Column(
            "status", sa.Enum("open", "reviewed", "resolved", name="reportstatus"), nullable=False
        ),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    for column in ("reporter_id", "target_type", "target_id", "created_at"):
        op.create_index(f"ix_reports_{column}", "reports", [column])
    op.create_table(
        "saved_searches",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("query", sa.String(140), nullable=False),
        sa.Column(
            "category",
            sa.Enum(
                "clothes", "textbooks", "tech", "dorm", "other", name="category", create_type=False
            ),
            nullable=True,
        ),
        sa.Column("max_price", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_saved_searches_user_id", "saved_searches", ["user_id"])
    op.create_table(
        "notifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("url", sa.String(500), nullable=True),
        sa.Column("read", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    for column in ("user_id", "kind", "read", "created_at"):
        op.create_index(f"ix_notifications_{column}", "notifications", [column])
    op.create_table(
        "offers",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("listing_id", sa.Integer(), sa.ForeignKey("listings.id"), nullable=False),
        sa.Column("buyer_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("seller_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("amount", sa.Float(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "pending", "accepted", "declined", "withdrawn", "completed", name="offerstatus"
            ),
            nullable=False,
        ),
        sa.Column("buyer_confirmed", sa.Boolean(), nullable=False),
        sa.Column("seller_confirmed", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    for column in ("listing_id", "buyer_id", "seller_id", "created_at"):
        op.create_index(f"ix_offers_{column}", "offers", [column])
    op.create_table(
        "product_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("name", sa.String(50), nullable=False),
        sa.Column("properties", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    for column in ("user_id", "name", "created_at"):
        op.create_index(f"ix_product_events_{column}", "product_events", [column])
    op.create_table(
        "auth_sessions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("refresh_token_hash", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("revoked", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_auth_sessions_user_id", "auth_sessions", ["user_id"])
    op.create_index(
        "ix_auth_sessions_refresh_token_hash", "auth_sessions", ["refresh_token_hash"], unique=True
    )
    op.create_index("ix_auth_sessions_expires_at", "auth_sessions", ["expires_at"])
    op.create_table(
        "media_assets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("owner_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("listing_id", sa.Integer(), sa.ForeignKey("listings.id"), nullable=True),
        sa.Column("url", sa.String(500), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_media_assets_owner_id", "media_assets", ["owner_id"])
    op.create_index("ix_media_assets_listing_id", "media_assets", ["listing_id"])
    op.create_index("ix_media_assets_url", "media_assets", ["url"], unique=True)
    op.create_index("ix_media_assets_created_at", "media_assets", ["created_at"])


def downgrade() -> None:
    for table in (
        "media_assets",
        "auth_sessions",
        "product_events",
        "offers",
        "notifications",
        "saved_searches",
        "reports",
        "blocks",
    ):
        op.drop_table(table)
    for column in ("deleted_at", "brand", "isbn", "course_code"):
        op.drop_index(f"ix_listings_{column}", table_name="listings")
    for column in (
        "deleted_at",
        "negotiable",
        "pickup_area",
        "brand",
        "isbn",
        "course_code",
        "size",
        "condition",
    ):
        op.drop_column("listings", column)
    op.drop_column("users", "is_admin")
    op.drop_column("users", "login_code_attempts")
