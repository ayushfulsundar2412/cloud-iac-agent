"""scan status and progress columns

Adds what a background worker needs to report on a scan: a validated status, the current stage,
a percentage, queue and finish times, and a safe error message for the user.

Nothing existing changes: `status` keeps its default ('running') and `started_at` is untouched,
so the current API behaves exactly as before. The queue step (phase A step 4) will start using
the new columns.

Revision ID: 0002
Revises: 0001
"""
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

STATUSES = ("queued", "running", "succeeded", "failed", "cancelled")


def upgrade() -> None:
    op.execute("ALTER TABLE scans ADD COLUMN progress_stage TEXT")
    op.execute("ALTER TABLE scans ADD COLUMN progress_pct INTEGER")
    op.execute("ALTER TABLE scans ADD COLUMN queued_at TIMESTAMPTZ")
    op.execute("ALTER TABLE scans ADD COLUMN finished_at TIMESTAMPTZ")
    op.execute("ALTER TABLE scans ADD COLUMN error_message TEXT")
    allowed = ", ".join(f"'{s}'" for s in STATUSES)
    op.execute(f"ALTER TABLE scans ADD CONSTRAINT scans_status_check CHECK (status IN ({allowed}))")
    op.execute(
        "ALTER TABLE scans ADD CONSTRAINT scans_progress_pct_check "
        "CHECK (progress_pct IS NULL OR progress_pct BETWEEN 0 AND 100)"
    )
    op.execute(
        "ALTER TABLE scans ADD CONSTRAINT scans_error_message_check "
        "CHECK (error_message IS NULL OR char_length(error_message) <= 500)"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE scans DROP CONSTRAINT IF EXISTS scans_error_message_check")
    op.execute("ALTER TABLE scans DROP CONSTRAINT IF EXISTS scans_progress_pct_check")
    op.execute("ALTER TABLE scans DROP CONSTRAINT IF EXISTS scans_status_check")
    for column in ("error_message", "finished_at", "queued_at", "progress_pct", "progress_stage"):
        op.execute(f"ALTER TABLE scans DROP COLUMN IF EXISTS {column}")
