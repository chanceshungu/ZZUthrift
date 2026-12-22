"""Keep consent history, record job heartbeats and deduplicate retried messages."""

import sqlalchemy as sa

from alembic import op

revision = "20261222_0009"
down_revision = "20261222_0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Every change is additive, so revision 0008 of the app still runs on this schema.
    op.create_table(
        "consent_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("method", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_consent_records_user_id", "consent_records", ["user_id"])
    op.execute(
        "INSERT INTO consent_records (user_id, version, method, created_at) "
        "SELECT id, terms_version, 'migrated', terms_accepted_at FROM users "
        "WHERE terms_version IS NOT NULL AND terms_accepted_at IS NOT NULL"
    )
    op.create_table(
        "job_runs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("detail", sa.JSON(), nullable=False),
        sa.Column("finished_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_job_runs_name", "job_runs", ["name"])
    op.create_index("ix_job_runs_finished_at", "job_runs", ["finished_at"])
    op.add_column("messages", sa.Column("client_id", sa.String(36), nullable=True))
    op.create_index("uq_messages_sender_client", "messages", ["sender_id", "client_id"], unique=True)


def downgrade() -> None:
    raise RuntimeError("Preserve consent records. The previous app version runs on this schema without a downgrade")
