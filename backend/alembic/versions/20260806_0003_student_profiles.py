"""Add student profile customization fields."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20260806_0003"
down_revision: str | None = "20260804_0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("major", sa.String(120), nullable=True))
    op.add_column("users", sa.Column("school_year", sa.String(40), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "school_year")
    op.drop_column("users", "major")
