"""Restore V1 furniture listings and the Poor condition."""
from alembic import op

revision = "20261216_0007"
down_revision = "20261027_0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # SQLite stores these as strings. PostgreSQL shares the category type
    # across listings, wanted posts and saved searches.
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE category ADD VALUE IF NOT EXISTS 'furniture'")
        op.execute("ALTER TYPE itemcondition ADD VALUE IF NOT EXISTS 'poor'")


def downgrade() -> None:
    # Older clients cannot deserialize the new values. Avoid silently
    # reclassifying items or deleting saved searches during a rollback.
    for table in ("listings", "wanted_posts", "saved_searches"):
        if op.get_bind().exec_driver_sql(
            f"SELECT 1 FROM {table} WHERE category = 'furniture' LIMIT 1"
        ).first():
            raise RuntimeError(f"Reclassify furniture in {table} before downgrading")
    if op.get_bind().exec_driver_sql(
        "SELECT 1 FROM listings WHERE condition = 'poor' LIMIT 1"
    ).first():
        raise RuntimeError("Update listings in poor condition before downgrading")
    # Unused enum labels may remain. PostgreSQL cannot drop a label in place.
