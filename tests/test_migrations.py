"""Migrations (Alembic). These run against the test database only."""
import pytest
from alembic import command
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.database import engine
from tests.conftest import alembic_config

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("db")]

HEAD = "0006"
NEW_COLUMNS = {"progress_stage", "progress_pct", "queued_at", "finished_at", "error_message"}


def scan_columns() -> set[str]:
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT column_name FROM information_schema.columns WHERE table_name = 'scans'")
        )
        return {r[0] for r in rows}


def current_version() -> str | None:
    with engine.connect() as conn:
        return conn.execute(text("SELECT version_num FROM alembic_version")).scalar()


def insert_scan(**extra) -> None:
    cols = ["account_id", "region", *extra]
    names = ", ".join(cols)
    marks = ", ".join(f":{c}" for c in cols)
    with engine.begin() as conn:
        conn.execute(
            text(f"INSERT INTO scans ({names}) VALUES ({marks})"),
            {"account_id": "111111111111", "region": "us-east-1", **extra},
        )


def test_database_is_at_head():
    assert current_version() == HEAD


def test_scan_gets_the_new_columns():
    assert NEW_COLUMNS <= scan_columns()


def test_a_new_scan_is_queued_and_has_not_started():
    insert_scan()
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT status, started_at, source_kind, progress_pct, error_message FROM scans")
        ).one()
    assert row.status == "queued"
    assert row.started_at is None
    assert row.source_kind is None
    assert row.progress_pct is None
    assert row.error_message is None


@pytest.mark.parametrize("kind", ["sample", "upload", None])
def test_source_kind_values(kind):
    insert_scan(source_kind=kind)


@pytest.mark.parametrize("kind", ["aws", "", "SAMPLE"])
def test_unknown_source_kind_is_refused(kind):
    with pytest.raises(IntegrityError):
        insert_scan(source_kind=kind)


def test_downgrade_to_0002_restores_the_old_start_time_rules():
    cfg = alembic_config()
    insert_scan(status="queued")  # started_at is empty here
    command.downgrade(cfg, "0002")
    try:
        with engine.connect() as conn:
            row = conn.execute(text("SELECT status, started_at FROM scans")).one()
        assert row.started_at is not None  # filled in, so NOT NULL can come back
        insert_scan(status="running")
        assert "source_kind" not in scan_columns()
    finally:
        with engine.begin() as conn:
            conn.execute(text("TRUNCATE scans RESTART IDENTITY CASCADE"))
        command.upgrade(cfg, "head")
    assert current_version() == HEAD


@pytest.mark.parametrize("status", ["queued", "running", "succeeded", "failed", "cancelled"])
def test_every_planned_status_is_allowed(status):
    insert_scan(status=status)


@pytest.mark.parametrize("status", ["done", "RUNNING", "", "pending"])
def test_unknown_status_is_refused(status):
    with pytest.raises(IntegrityError):
        insert_scan(status=status)


@pytest.mark.parametrize("pct", [0, 50, 100])
def test_progress_inside_range_is_allowed(pct):
    insert_scan(progress_pct=pct)


@pytest.mark.parametrize("pct", [-1, 101])
def test_progress_outside_range_is_refused(pct):
    with pytest.raises(IntegrityError):
        insert_scan(progress_pct=pct)


def test_error_message_is_capped_at_500_characters():
    insert_scan(error_message="x" * 500)
    with pytest.raises(IntegrityError):
        insert_scan(error_message="x" * 501)


def test_downgrade_then_upgrade_round_trip():
    cfg = alembic_config()
    command.downgrade(cfg, "0001")
    try:
        assert current_version() == "0001"
        assert not (NEW_COLUMNS & scan_columns())
        # With the check gone, the old default behaviour must still hold.
        insert_scan(status="anything-goes-at-baseline")
    finally:
        with engine.begin() as conn:
            conn.execute(text("TRUNCATE scans RESTART IDENTITY CASCADE"))
        command.upgrade(cfg, "head")
    assert current_version() == HEAD
    assert NEW_COLUMNS <= scan_columns()


def test_upgrade_works_on_a_database_made_before_alembic():
    """An existing dev database has the four tables but no alembic_version table."""
    cfg = alembic_config()
    command.downgrade(cfg, "0001")
    try:
        with engine.begin() as conn:
            conn.execute(text("DROP TABLE alembic_version"))
        command.upgrade(cfg, "head")  # must not fail with "table already exists"
        assert current_version() == HEAD
    finally:
        # Leave the database at head whatever happened above.
        if current_version() != "0002":
            command.upgrade(cfg, "head")
    assert NEW_COLUMNS <= scan_columns()


def test_access_requests_table_has_length_checks():
    good = {"name": "A", "email": "a@b.co", "company": "C", "role": "R"}
    with engine.begin() as conn:
        conn.execute(
            text("INSERT INTO access_requests (name, email, company, role) VALUES (:name, :email, :company, :role)"), good
        )
        assert conn.execute(text("SELECT message FROM access_requests")).scalar() == ""
    for bad in ({"name": ""}, {"role": "x" * 81}, {"email": "x"}):
        with pytest.raises(IntegrityError):
            with engine.begin() as conn:
                conn.execute(
                    text("INSERT INTO access_requests (name, email, company, role) VALUES (:name, :email, :company, :role)"),
                    {**good, **bad},
                )


def test_downgrade_to_0004_drops_access_requests_and_upgrade_brings_it_back():
    cfg = alembic_config()
    command.downgrade(cfg, "0004")
    try:
        with engine.connect() as conn:
            assert conn.execute(text("SELECT to_regclass('access_requests')")).scalar() is None
    finally:
        command.upgrade(cfg, "head")
    with engine.connect() as conn:
        assert conn.execute(text("SELECT to_regclass('access_requests')")).scalar() is not None
    assert current_version() == HEAD


def findings_and_cost_exist() -> tuple[bool, bool]:
    with engine.connect() as conn:
        table = conn.execute(text("SELECT to_regclass('findings')")).scalar() is not None
        column = conn.execute(
            text(
                "SELECT count(*) FROM information_schema.columns "
                "WHERE table_name = 'resources' AND column_name = 'monthly_cost_usd'"
            )
        ).scalar()
    return table, bool(column)


def test_0006_removes_findings_and_cost_but_keeps_scans_and_resources():
    cfg = alembic_config()
    assert findings_and_cost_exist() == (False, False)
    command.downgrade(cfg, "0005")
    try:
        assert findings_and_cost_exist() == (True, True)
        with engine.begin() as conn:  # an old scan that still has a finding
            scan = conn.execute(
                text("INSERT INTO scans (account_id, region) VALUES ('1', 'us-east-1') RETURNING id")
            ).scalar_one()
            resource = conn.execute(
                text(
                    "INSERT INTO resources (scan_id, resource_type, resource_id, monthly_cost_usd) "
                    "VALUES (:s, 's3_bucket', 'b', 5) RETURNING id"
                ),
                {"s": scan},
            ).scalar_one()
            conn.execute(
                text(
                    "INSERT INTO findings (scan_id, resource_id, rule_id, severity, category, title) "
                    "VALUES (:s, :r, 'x', 'high', 'risk', 't')"
                ),
                {"s": scan, "r": resource},
            )
    finally:
        command.upgrade(cfg, "head")
    assert findings_and_cost_exist() == (False, False)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM scans")).scalar() == 1
        assert conn.execute(text("SELECT resource_id FROM resources")).scalar_one() == "b"
