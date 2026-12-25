"""scans for the queue: queued by default, start time only once started, and a source

- `status` now defaults to 'queued' (a new scan waits for a worker).
- `started_at` may be empty and has no default: a queued scan has not started yet.
  The old POST /scans now sets status 'running' and started_at itself, so it behaves as before.
- `source_kind` says where a scan reads from. It is empty for scans made by the old API,
  which is how the new /api/v1 routes tell the two kinds apart.

Revision ID: 0003
Revises: 0002
"""
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE scans ALTER COLUMN started_at DROP DEFAULT")
    op.execute("ALTER TABLE scans ALTER COLUMN started_at DROP NOT NULL")
    op.execute("ALTER TABLE scans ALTER COLUMN status SET DEFAULT 'queued'")
    op.execute("ALTER TABLE scans ADD COLUMN source_kind TEXT")
    op.execute(
        "ALTER TABLE scans ADD CONSTRAINT scans_source_kind_check "
        "CHECK (source_kind IS NULL OR source_kind IN ('sample', 'upload'))"
    )
    op.execute("CREATE INDEX scans_active_idx ON scans (status) WHERE source_kind IS NOT NULL")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS scans_active_idx")
    op.execute("ALTER TABLE scans DROP CONSTRAINT IF EXISTS scans_source_kind_check")
    op.execute("ALTER TABLE scans DROP COLUMN IF EXISTS source_kind")
    op.execute("UPDATE scans SET started_at = COALESCE(started_at, queued_at, now()) WHERE started_at IS NULL")
    op.execute("ALTER TABLE scans ALTER COLUMN started_at SET DEFAULT now()")
    op.execute("ALTER TABLE scans ALTER COLUMN started_at SET NOT NULL")
    op.execute("ALTER TABLE scans ALTER COLUMN status SET DEFAULT 'running'")
