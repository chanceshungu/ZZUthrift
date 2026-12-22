"""Add structured counteroffers."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20260806_0004"
down_revision: str | None = "20260806_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "offers",
        sa.Column("last_offered_by", sa.String(10), server_default="buyer", nullable=False),
    )
    op.add_column(
        "offers", sa.Column("counter_count", sa.Integer(), server_default="0", nullable=False)
    )


def downgrade() -> None:
    op.drop_column("offers", "counter_count")
    op.drop_column("offers", "last_offered_by")
