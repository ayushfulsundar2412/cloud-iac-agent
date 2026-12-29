"""Phase A step 4: the scan queue, the worker's job, the sweeper, progress events and /api/v1.

No test here touches Redis: the queue is replaced by a fake, and the job function is called directly.
"""
import json

import pytest
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app import api_v1, jobs, scan_runner
from app.api_v1 import get_enqueuer, scan_events
from app.database import engine
from app.jobs import QueueUnavailable
from app.main import app
from app.scan_runner import (
    MSG_ESTATE,
    MSG_GENERIC,
    MSG_NOT_QUEUED,
    MSG_UPLOAD_GONE,
    MSG_STUCK,
    run_scan,
    sweep_stuck_scans,
)

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("db")]


# ---------- helpers ----------

def make_scan(status="queued", source_kind="sample", **extra) -> int:
    cols = {"account_id": "123456789012", "region": "us-east-1", "status": status, "source_kind": source_kind, **extra}
    names = ", ".join(cols)
    marks = ", ".join(f":{c}" for c in cols)
    with engine.begin() as conn:
        return conn.execute(text(f"INSERT INTO scans ({names}) VALUES ({marks}) RETURNING id"), cols).scalar_one()


def scan_row(scan_id: int):
    with engine.connect() as conn:
        return conn.execute(text("SELECT * FROM scans WHERE id = :id"), {"id": scan_id}).mappings().one()


def count(table: str, scan_id: int) -> int:
    with engine.connect() as conn:
        return conn.execute(text(f"SELECT count(*) FROM {table} WHERE scan_id = :id"), {"id": scan_id}).scalar_one()


@pytest.fixture(autouse=True)
def output_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("SCAN_OUTPUT_DIR", str(tmp_path / "scans"))
    return tmp_path / "scans"


@pytest.fixture
def queued_ids():
    """Replaces the real queue with a list that records which scan ids were queued."""
    ids: list[int] = []
    app.dependency_overrides[get_enqueuer] = lambda: ids.append
    yield ids
    app.dependency_overrides.pop(get_enqueuer, None)


# ---------- POST /api/v1/scans ----------

def test_post_queues_a_sample_scan(client, queued_ids):
    r = client.post("/api/v1/scans", json={"source": "sample"})
    assert r.status_code == 202
    body = r.json()
    assert body == {"id": body["id"], "status": "queued"}
    assert queued_ids == [body["id"]]
    row = scan_row(body["id"])
    assert row["status"] == "queued" and row["source_kind"] == "sample"
    assert row["queued_at"] is not None and row["started_at"] is None


@pytest.mark.parametrize(
    "payload",
    [
        {"source": "aws"},
        {"source": "upload"},
        {"source": "upload", "upload_id": "not-a-uuid"},
        {"source": "sample", "upload_id": "3f2b8c1e-9d4a-4e7b-8a61-0c5d2f9e7b10"},
        {},
        {"source": "sample", "path": "/etc/passwd"},
    ],
)
def test_post_rejects_bad_requests_with_the_error_shape(client, queued_ids, payload):
    r = client.post("/api/v1/scans", json=payload)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "validation_error" and err["fields"]
    assert queued_ids == []


def test_only_one_active_scan_at_a_time(client, queued_ids):
    first = client.post("/api/v1/scans", json={"source": "sample"}).json()["id"]
    r = client.post("/api/v1/scans", json={"source": "sample"})
    assert r.status_code == 409
    assert r.json()["error"]["code"] == "scan_in_progress"
    with engine.begin() as conn:
        conn.execute(text("UPDATE scans SET status = 'succeeded' WHERE id = :id"), {"id": first})
    assert client.post("/api/v1/scans", json={"source": "sample"}).status_code == 202


def test_old_api_scans_do_not_block_new_ones(client, queued_ids):
    assert client.post("/scans", json={"account_id": "123456789012", "region": "us-east-1"}).status_code == 201
    assert client.post("/api/v1/scans", json={"source": "sample"}).status_code == 202


def test_a_dead_queue_fails_the_scan_with_a_safe_message(client):
    def broken(scan_id):
        raise QueueUnavailable("redis://user:secret@host:6379 refused")

    app.dependency_overrides[get_enqueuer] = lambda: broken
    try:
        r = client.post("/api/v1/scans", json={"source": "sample"})
    finally:
        app.dependency_overrides.pop(get_enqueuer, None)
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "queue_unavailable"
    assert "secret" not in r.text
    row = scan_row(1)
    assert row["status"] == "failed" and row["error_message"] == MSG_NOT_QUEUED
    # and it does not block the next attempt
    app.dependency_overrides[get_enqueuer] = lambda: (lambda i: None)
    try:
        assert client.post("/api/v1/scans", json={"source": "sample"}).status_code == 202
    finally:
        app.dependency_overrides.pop(get_enqueuer, None)


def test_without_redis_configured_the_real_queue_says_503(client):
    r = client.post("/api/v1/scans", json={"source": "sample"})  # REDIS_URL is empty in tests
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "queue_unavailable"


# ---------- GET /api/v1/scans ----------

def test_get_one_scan_and_404s(client):
    sid = make_scan(status="running", progress_stage="evaluate_rules", progress_pct=50)
    body = client.get(f"/api/v1/scans/{sid}").json()
    assert body["status"] == "running" and body["stage"] == "evaluate_rules" and body["progress_pct"] == 50
    assert body["counts"] is None
    missing = client.get("/api/v1/scans/999")
    assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"
    legacy = make_scan(source_kind=None)
    assert client.get(f"/api/v1/scans/{legacy}").status_code == 404  # not a new-style scan


def test_list_is_newest_first_and_pages(client):
    ids = [make_scan() for _ in range(5)]
    make_scan(source_kind=None)  # old-style, must not appear
    first = client.get("/api/v1/scans?limit=2").json()
    assert [s["id"] for s in first["items"]] == [ids[4], ids[3]]
    second = client.get(f"/api/v1/scans?limit=2&cursor={first['next_cursor']}").json()
    assert [s["id"] for s in second["items"]] == [ids[2], ids[1]]
    last = client.get(f"/api/v1/scans?limit=2&cursor={second['next_cursor']}").json()
    assert [s["id"] for s in last["items"]] == [ids[0]] and last["next_cursor"] is None


@pytest.mark.parametrize("query", ["limit=0", "limit=101", "cursor=0", "cursor=abc"])
def test_list_validates_its_query(client, query):
    r = client.get(f"/api/v1/scans?{query}")
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"


def test_old_routes_still_work_with_queued_scans(client):
    make_scan()  # started_at is empty
    r = client.get("/scans")
    assert r.status_code == 200 and r.json()[0]["started_at"] is None


def test_old_create_scan_still_reports_running_with_a_start_time(client):
    body = client.post("/scans", json={"account_id": "123456789012", "region": "us-east-1"}).json()
    assert body["status"] == "running" and body["started_at"] is not None


def test_old_validation_errors_keep_fastapi_shape(client):
    r = client.post("/scans", json={})
    assert r.status_code == 422 and "detail" in r.json()


# ---------- the job ----------

def test_run_scan_succeeds_and_matches_the_pinned_demo_numbers(client, output_dir, monkeypatch):
    stages = []
    real = scan_runner._set_progress
    monkeypatch.setattr(scan_runner, "_set_progress", lambda sid, stage: (stages.append(stage), real(sid, stage)))
    sid = make_scan()
    assert run_scan(sid) == "succeeded"
    assert stages == ["load_source", "save_resources", "evaluate_rules", "generate_terraform", "build_report"]
    row = scan_row(sid)
    assert row["status"] == "succeeded" and row["progress_pct"] == 100 and row["progress_stage"] == "done"
    assert row["started_at"] is not None and row["finished_at"] is not None and row["error_message"] is None
    assert count("resources", sid) == 15 and count("findings", sid) == 13
    body = client.get(f"/api/v1/scans/{sid}").json()
    assert body["counts"] == {"resources": 15, "findings": 13, "high": 4, "medium": 5, "low": 4}
    out = output_dir / str(sid)
    assert (out / "report.json").is_file() and (out / "terraform" / "fixes.diff").is_file()
    report = json.loads((out / "report.json").read_text(encoding="utf-8"))
    assert report["summary"]["resources_checked"] == 15 and report["summary"]["findings"] == 13


def test_run_scan_ignores_scans_that_are_not_waiting(output_dir):
    sid = make_scan()
    assert run_scan(sid) == "succeeded"
    before = dict(scan_row(sid))
    assert run_scan(sid) == "skipped"  # a duplicate job does nothing
    assert dict(scan_row(sid)) == before
    assert run_scan(424242) == "skipped"
    old_style = make_scan(status="queued", source_kind=None)
    assert run_scan(old_style) == "skipped"


def test_running_the_same_scan_again_does_not_duplicate_rows(output_dir):
    sid = make_scan()
    run_scan(sid)
    with engine.begin() as conn:
        conn.execute(text("UPDATE scans SET status = 'queued' WHERE id = :id"), {"id": sid})
    assert run_scan(sid) == "succeeded"
    assert count("resources", sid) == 15 and count("findings", sid) == 13


def test_an_upload_scan_without_its_file_fails_safely(output_dir):
    sid = make_scan(source_kind="upload")  # no stored upload behind it
    assert run_scan(sid) == "failed"
    row = scan_row(sid)
    assert row["status"] == "failed" and row["error_message"] == MSG_UPLOAD_GONE and row["finished_at"] is not None


def test_a_bad_estate_gives_a_fixed_message_not_the_file_text(output_dir, tmp_path, monkeypatch):
    bad = tmp_path / "bad.json"
    bad.write_text('{"scan": {"account_id": "<script>alert(1)</script>"}}', encoding="utf-8")
    monkeypatch.setitem(scan_runner.SOURCE_FILES, "sample", bad)
    sid = make_scan()
    assert run_scan(sid) == "failed"
    msg = scan_row(sid)["error_message"]
    assert msg == MSG_ESTATE and "script" not in msg


def test_an_unexpected_crash_hides_its_details(output_dir, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("password=hunter2 at C:\\secret\\path")

    monkeypatch.setattr(scan_runner, "run_pipeline", boom)
    sid = make_scan()
    assert run_scan(sid) == "failed"
    msg = scan_row(sid)["error_message"]
    assert msg == MSG_GENERIC and "hunter2" not in msg


def test_a_scan_cancelled_midway_stays_cancelled(output_dir, monkeypatch):
    sid = make_scan()
    real = scan_runner.run_pipeline

    def cancel_then_continue(*args, on_stage=None, **kwargs):
        with engine.begin() as conn:
            conn.execute(text("UPDATE scans SET status = 'cancelled' WHERE id = :id"), {"id": sid})
        return real(*args, on_stage=on_stage, **kwargs)

    monkeypatch.setattr(scan_runner, "run_pipeline", cancel_then_continue)
    assert run_scan(sid) == "aborted"
    assert scan_row(sid)["status"] == "cancelled"


def test_a_database_hiccup_requeues_the_scan_and_lets_the_queue_retry(output_dir, monkeypatch):
    def hiccup(path, check_size=True):
        raise OperationalError("SELECT 1", {}, Exception("connection lost"))

    monkeypatch.setattr(scan_runner, "load_estate", hiccup)
    sid = make_scan()
    with pytest.raises(OperationalError):
        run_scan(sid)
    row = scan_row(sid)
    assert row["status"] == "queued" and row["error_message"] is None
    monkeypatch.undo()
    monkeypatch.setenv("SCAN_OUTPUT_DIR", str(output_dir))
    assert run_scan(sid) == "succeeded"  # the retry works


def test_output_folder_comes_from_the_integer_id_only(output_dir):
    assert scan_runner.scan_output_dir(7) == output_dir / "7"
    assert scan_runner.scan_output_dir("7") == output_dir / "7"
    with pytest.raises(ValueError):
        scan_runner.scan_output_dir("../../etc")


# ---------- the sweeper ----------

def age(scan_id: int, column: str, interval: str) -> None:
    """Pretend a scan's start or queue time was `interval` ago (column and interval are fixed test text)."""
    with engine.begin() as conn:
        conn.execute(text(f"UPDATE scans SET {column} = now() - interval '{interval}' WHERE id = :id"), {"id": scan_id})


def test_sweeper_fails_only_scans_that_are_far_too_old():
    old_run = make_scan(status="running")
    age(old_run, "started_at", "2 hours")
    fresh_run = make_scan(status="running")
    age(fresh_run, "started_at", "1 minute")
    old_queue = make_scan(status="queued")
    age(old_queue, "queued_at", "3 hours")
    fresh_queue = make_scan(status="queued")
    age(fresh_queue, "queued_at", "1 minute")
    legacy = make_scan(status="running", source_kind=None)
    age(legacy, "started_at", "9 days")

    assert sweep_stuck_scans() == 2
    assert scan_row(old_run)["status"] == "failed" and scan_row(old_run)["error_message"] == MSG_STUCK
    assert scan_row(old_queue)["status"] == "failed"
    assert scan_row(fresh_run)["status"] == "running"
    assert scan_row(fresh_queue)["status"] == "queued"
    assert scan_row(legacy)["status"] == "running"  # the old API is never touched


# ---------- progress events ----------

def parse(events: list[str]):
    out = []
    for chunk in events:
        if chunk.startswith("event: progress"):
            out.append(json.loads(chunk.split("data: ", 1)[1]))
    return out


def test_events_for_a_finished_scan_send_one_event_and_stop():
    sid = make_scan(status="failed", error_message=MSG_GENERIC)
    events = list(scan_events(sid))
    assert len(events) == 1
    assert parse(events) == [{"status": "failed", "stage": None, "progress_pct": None, "error_message": MSG_GENERIC}]


def test_events_follow_a_scan_through_its_stages(monkeypatch):
    sid = make_scan()
    steps = iter(
        [
            "UPDATE scans SET status='running', progress_stage='load_source', progress_pct=10 WHERE id=:id",
            "UPDATE scans SET progress_stage='evaluate_rules', progress_pct=50 WHERE id=:id",
            "UPDATE scans SET status='succeeded', progress_stage='done', progress_pct=100 WHERE id=:id",
        ]
    )

    def advance(_seconds):
        with engine.begin() as conn:
            conn.execute(text(next(steps)), {"id": sid})

    monkeypatch.setattr(api_v1, "_sleep", advance)
    events = parse(list(scan_events(sid)))
    assert [(e["status"], e["progress_pct"]) for e in events] == [
        ("queued", None),
        ("running", 10),
        ("running", 50),
        ("succeeded", 100),
    ]


def test_events_send_keep_alives_then_time_out(monkeypatch):
    sid = make_scan()
    monkeypatch.setattr(api_v1, "_sleep", lambda s: None)
    chunks = list(scan_events(sid, poll_seconds=1, max_seconds=5, heartbeat_seconds=2))
    assert chunks[0].startswith("event: progress")
    assert ": keep-alive\n\n" in chunks
    assert chunks[-1].startswith("event: timeout")


def test_events_say_gone_if_the_scan_disappears(monkeypatch):
    sid = make_scan()

    def delete(_s):
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM scans WHERE id = :id"), {"id": sid})

    monkeypatch.setattr(api_v1, "_sleep", delete)
    assert list(scan_events(sid))[-1].startswith("event: gone")


def test_events_route(client):
    sid = make_scan(status="succeeded", progress_stage="done", progress_pct=100)
    r = client.get(f"/api/v1/scans/{sid}/events")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    assert r.headers["cache-control"] == "no-cache"
    assert 'event: progress' in r.text and '"succeeded"' in r.text
    missing = client.get("/api/v1/scans/999/events")
    assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"


# ---------- the queue module ----------

def test_enqueue_without_redis_raises_queue_unavailable():
    with pytest.raises(QueueUnavailable):
        jobs.enqueue_scan(1)


def test_enqueue_sends_an_integer_id_with_a_timeout_and_one_retry(monkeypatch):
    seen = {}

    class FakeQueue:
        def __init__(self, name, connection):
            seen["name"] = name

        def enqueue(self, func, *args, **kwargs):
            seen.update(func=func, args=args, kwargs=kwargs)

    monkeypatch.setattr(jobs, "get_redis", lambda: object())
    monkeypatch.setattr(jobs, "Queue", FakeQueue)
    jobs.enqueue_scan("12")
    assert seen["name"] == "scans" and seen["func"] is run_scan and seen["args"] == (12,)
    assert seen["kwargs"]["job_timeout"] == scan_runner.JOB_TIMEOUT_SECONDS
    assert seen["kwargs"]["retry"].max == 1


# ---------- recovering from a broken worker or database ----------

def test_the_retry_has_no_delay_because_nothing_runs_delayed_jobs(monkeypatch):
    seen = {}

    class FakeQueue:
        def __init__(self, *args, **kwargs):
            pass

        def enqueue(self, *args, **kwargs):
            seen.update(kwargs)

    monkeypatch.setattr(jobs, "get_redis", lambda: None)
    monkeypatch.setattr(jobs, "Queue", FakeQueue)
    jobs.enqueue_scan(1)
    assert seen["retry"].max == 1
    assert not any(seen["retry"].intervals)


def test_a_database_error_on_the_last_attempt_fails_the_scan(output_dir, monkeypatch):
    class SpentJob:
        retries_left = 0

    def hiccup(path, check_size=True):
        raise OperationalError("SELECT 1", {}, Exception("connection lost"))

    monkeypatch.setattr(scan_runner, "load_estate", hiccup)
    monkeypatch.setattr(scan_runner, "get_current_job", lambda: SpentJob(), raising=False)
    sid = make_scan()
    with pytest.raises(OperationalError):
        run_scan(sid)
    row = scan_row(sid)
    assert row["status"] == "failed" and "connection lost" not in row["error_message"]


def test_a_dead_scan_does_not_block_a_new_one(client, queued_ids):
    dead = make_scan(status="running")
    age(dead, "started_at", "2 hours")
    r = client.post("/api/v1/scans", json={"source": "sample"})
    assert r.status_code == 202
    assert scan_row(dead)["status"] == "failed"
