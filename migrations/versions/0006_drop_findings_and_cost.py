"""drop the findings table and the monthly cost column

The cost and risk report was removed, so nothing reads or writes these any more. This deletes the
stored rows for good. A downgrade brings back the empty table and column, not the old rows.

Revision ID: 0006
Revises: 0005
"""
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("DROP TABLE IF EXISTS findings")
    op.execute("ALTER TABLE resources DROP COLUMN IF EXISTS monthly_cost_usd")


def downgrade() -> None:
    op.execute("ALTER TABLE resources ADD COLUMN monthly_cost_usd NUMERIC(10,2)")
    op.execute(
        """
        CREATE TABLE findings (
            id           SERIAL PRIMARY KEY,
            scan_id      INTEGER NOT NULL REFERENCES scans(id),
            resource_id  INTEGER NOT NULL REFERENCES resources(id),
            rule_id      TEXT NOT NULL,
            severity     TEXT NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
            category     TEXT NOT NULL CHECK (category IN ('risk', 'cost')),
            title        TEXT NOT NULL,
            detail       JSONB NOT NULL DEFAULT '{}',
            created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
            UNIQUE (scan_id, resource_id, rule_id)
        )
        """
    )
