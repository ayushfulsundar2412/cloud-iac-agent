"""access requests: people who ask for access from the public website

Holds a name, work email, company, role and a short message. It is personal data: nothing else reads it
yet, and it is only ever shown by the owner querying the database. There are no cloud fields of any kind.

Revision ID: 0005
Revises: 0004
"""
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE access_requests (
            id          BIGSERIAL PRIMARY KEY,
            name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
            email       TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
            company     TEXT NOT NULL CHECK (char_length(company) BETWEEN 1 AND 120),
            role        TEXT NOT NULL CHECK (char_length(role) BETWEEN 1 AND 80),
            message     TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS access_requests")
