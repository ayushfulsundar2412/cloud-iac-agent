import os
from pathlib import Path

import pytest
from dotenv import load_dotenv

load_dotenv()

TEST_URL = os.environ.get("TEST_DATABASE_URL", "")
os.environ["REDIS_URL"] = ""  # tests never touch Redis
# Safety net: refuse to run if this doesn't look like a test database
assert not TEST_URL or TEST_URL.rsplit("/", 1)[-1].endswith("_test"), "TEST_DATABASE_URL must end in _test"

# Must happen BEFORE importing the app, because database.py reads this on import.
# Without a test database we point at an address nothing listens on, so a test can never
# fall back to the development database in .env. Nothing connects until a test asks for it.
os.environ["DATABASE_URL"] = TEST_URL or "postgresql+psycopg2://nobody@127.0.0.1:1/not_configured_test"

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402

ROOT = Path(__file__).parent.parent


def alembic_config() -> Config:
    """Alembic settings with absolute paths, so tests work from any folder. The database comes
    from DATABASE_URL, which is the test database (set above)."""
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    return cfg


@pytest.fixture(scope="session")
def database_schema():
    """Once per test run: drop everything, then build the tables by running the migrations.
    Fails (never skips) without a database, so a run cannot pass by leaving these tests out."""
    if not TEST_URL:
        pytest.fail("TEST_DATABASE_URL is not set, and this test needs a database", pytrace=False)
    with engine.begin() as conn:
        conn.execute(
            text(
                "DROP TABLE IF EXISTS findings, resource_dependencies, resources, scans, "
                "estate_uploads, access_requests, alembic_version CASCADE"
            )
        )
    command.upgrade(alembic_config(), "head")


@pytest.fixture
def db(database_schema):
    """Empty the tables before a test, so tests don't affect each other.
    A test file that touches the database asks for this with `pytestmark` (see test_api.py)."""
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE findings, resource_dependencies, resources, scans, estate_uploads, access_requests "
                "RESTART IDENTITY CASCADE"
            )
        )


@pytest.fixture
def client(db):
    return TestClient(app)
