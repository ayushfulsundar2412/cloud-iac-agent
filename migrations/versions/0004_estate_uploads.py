"""estate uploads: a checked estate file waits here until a scan uses it

The API validates an uploaded estate file and stores the parsed content. A scan then refers to it by id,
so the worker never reads a path or raw upload from the request. Unused uploads are deleted after a day.

Revision ID: 0004
Revises: 0003
"""
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE estate_uploads (
            id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            content         JSONB NOT NULL,
            resource_count  INTEGER NOT NULL CHECK (resource_count > 0),
            layer_count     INTEGER NOT NULL CHECK (layer_count > 0),
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("ALTER TABLE scans ADD COLUMN upload_id UUID REFERENCES estate_uploads(id)")


def downgrade() -> None:
    op.execute("ALTER TABLE scans DROP COLUMN IF EXISTS upload_id")
    op.execute("DROP TABLE IF EXISTS estate_uploads")
