import os
from pathlib import Path

import pytest
from dotenv import load_dotenv

load_dotenv()

TEST_URL = os.environ["TEST_DATABASE_URL"]
os.environ["REDIS_URL"] = ""  # tests never touch Redis
# Safety net: refuse to run if this doesn't look like a test database
assert TEST_URL.rsplit("/", 1)[-1].endswith("_test"), "TEST_DATABASE_URL must end in _test"

# Must happen BEFORE importing the app, because database.py reads this on import
os.environ["DATABASE_URL"] = TEST_URL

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


@pytest.fixture(scope="session", autouse=True)
def create_schema():
    """Once per test run: drop everything, then build the tables by running the migrations."""
    with engine.begin() as conn:
        conn.execute(
            text(
                "DROP TABLE IF EXISTS findings, resource_dependencies, resources, scans, "
                "estate_uploads, access_requests, alembic_version CASCADE"
            )
        )
    command.upgrade(alembic_config(), "head")


@pytest.fixture(autouse=True)
def clean_tables():
    """Before every test: empty the tables so tests don't affect each other."""
    with engine.begin() as conn:
        conn.execute(
            text(
                "TRUNCATE findings, resource_dependencies, resources, scans, estate_uploads, access_requests "
                "RESTART IDENTITY CASCADE"
            )
        )


@pytest.fixture
def client():
    return TestClient(app)