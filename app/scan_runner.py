"""Runs one scan in the background worker.

The job only carries a scan id. What to read (the source) and where to write come from the
database row and from this code, never from the job, so a job cannot point at a path.

Stages (the percent is what the browser shows):
    load source 10 -> save resources 30 -> evaluate rules 50 -> generate terraform 70 -> build report 90 -> done 100

Failures never show raw error text to the user: they get one of the fixed messages below,
and the details go to the server log only.
"""
import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path

from rq import get_current_job
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.database import engine
from app.estate import EstateError, load_estate
from app.findings import evaluate
from app.pipeline import run_pipeline
from app.scan_store import replace_findings

logger = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
SAMPLE_ESTATE = ROOT / "sample" / "estate.json"
SOURCE_FILES = {"sample": SAMPLE_ESTATE}  # an upload is written to this scan's own folder when it runs

JOB_TIMEOUT_SECONDS = 300
STUCK_RUNNING_MINUTES = 15  # well past the job timeout
STUCK_QUEUED_MINUTES = 60

STAGE_LOAD, STAGE_SAVE, STAGE_RULES, STAGE_TERRAFORM, STAGE_REPORT, STAGE_DONE = (
    "load_source",
    "save_resources",
    "evaluate_rules",
    "generate_terraform",
    "build_report",
    "done",
)
STAGE_PERCENT = {
    STAGE_LOAD: 10,
    STAGE_SAVE: 30,
    STAGE_RULES: 50,
    STAGE_TERRAFORM: 70,
    STAGE_REPORT: 90,
    STAGE_DONE: 100,
}

MSG_ESTATE = "The estate data was not valid, so the scan could not run."
MSG_SOURCE = "This kind of source cannot be scanned yet."
MSG_GENERIC = "The scan failed. Please try again."
MSG_STUCK = "The scan did not finish in time."
MSG_UPLOAD_GONE = "The uploaded file is no longer available. Upload it again."
UPLOAD_KEEP_HOURS = 24
MSG_NOT_QUEUED = "The scan could not be queued. Please try again."


class ScanAborted(Exception):
    """The scan is no longer running (cancelled or swept). Stop quietly."""


def scan_output_dir(scan_id: int) -> Path:
    """Where this scan's files go. Built from an integer id and a fixed base, never from user text."""
    base = Path(os.environ.get("SCAN_OUTPUT_DIR") or ROOT / "build" / "scans")
    return base / str(int(scan_id))


def _set_progress(scan_id: int, stage: str) -> None:
    with engine.begin() as conn:
        changed = conn.execute(
            text(
                "UPDATE scans SET progress_stage = :stage, progress_pct = :pct "
                "WHERE id = :id AND status = 'running'"
            ),
            {"id": scan_id, "stage": stage, "pct": STAGE_PERCENT[stage]},
        ).rowcount
    if not changed:
        raise ScanAborted()


def fail_scan(scan_id: int, message: str) -> None:
    """Mark a scan failed with a safe message. Does nothing if it already finished."""
    with engine.begin() as conn:
        conn.execute(
            text(
                "UPDATE scans SET status = 'failed', error_message = :msg, finished_at = now() "
                "WHERE id = :id AND status IN ('queued', 'running')"
            ),
            {"id": scan_id, "msg": message},
        )


def _claim(scan_id: int):
    """Move queued -> running. Returns (source kind, upload id), or None if there is nothing to do."""
    with engine.begin() as conn:
        row = conn.execute(
            text(
                "UPDATE scans SET status = 'running', started_at = now(), progress_stage = NULL, "
                "progress_pct = 0, error_message = NULL "
                "WHERE id = :id AND status = 'queued' AND source_kind IS NOT NULL "
                "RETURNING source_kind, upload_id"
            ),
            {"id": scan_id},
        ).first()
    return tuple(row) if row else None


def _estate_file_for_upload(scan_id: int, upload_id) -> Path | None:
    """Write an uploaded (already checked) estate into this scan's own folder and return its path."""
    if upload_id is None:
        return None
    with engine.connect() as conn:
        content = conn.execute(
            text("SELECT content FROM estate_uploads WHERE id = :id"), {"id": upload_id}
        ).scalar()
    if content is None:
        return None
    folder = scan_output_dir(scan_id)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "estate.json"
    path.write_text(json.dumps(content), encoding="utf-8")
    return path


def _save_resources(scan_id: int, estate: dict) -> list[dict]:
    """Replace this scan's rows with the estate. Returns rows shaped for the rules engine."""
    ids = {}  # position in the file -> database id
    rows = []
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM findings WHERE scan_id = :sid"), {"sid": scan_id})
        conn.execute(text("DELETE FROM resource_dependencies WHERE scan_id = :sid"), {"sid": scan_id})
        conn.execute(text("DELETE FROM resources WHERE scan_id = :sid"), {"sid": scan_id})
        for r in estate["resources"]:
            new_id = conn.execute(
                text(
                    "INSERT INTO resources (scan_id, resource_type, resource_id, name, app, config) "
                    "VALUES (:sid, :rtype, :rid, :name, :app, CAST(:config AS JSONB)) RETURNING id"
                ),
                {
                    "sid": scan_id,
                    "rtype": r["resource_type"],
                    "rid": r["resource_id"],
                    "name": r["name"],
                    "app": r["app"],
                    "config": json.dumps(r["config"]),
                },
            ).scalar_one()
            ids[r["id"]] = new_id
            rows.append({"id": new_id, "resource_type": r["resource_type"], "config": r["config"]})
        for d in estate["dependencies"]:
            conn.execute(
                text(
                    "INSERT INTO resource_dependencies "
                    "(scan_id, from_resource_id, to_resource_id, relationship) "
                    "VALUES (:sid, :a, :b, :rel)"
                ),
                {
                    "sid": scan_id,
                    "a": ids[d["from_resource_id"]],
                    "b": ids[d["to_resource_id"]],
                    "rel": d["relationship"],
                },
            )
    return rows


def run_scan(scan_id: int) -> str:
    """The job. Returns the final status, or 'skipped' if the scan was not waiting in the queue."""
    sweep_stuck_scans()
    sweep_old_uploads()
    claimed = _claim(scan_id)
    if claimed is None:
        logger.info("scan %s: nothing to do (not queued)", scan_id)
        return "skipped"
    source_kind, upload_id = claimed

    try:
        if source_kind == "upload":
            path = _estate_file_for_upload(scan_id, upload_id)
            if path is None:
                fail_scan(scan_id, MSG_UPLOAD_GONE)
                return "failed"
        else:
            path = SOURCE_FILES.get(source_kind)
        if path is None:
            fail_scan(scan_id, MSG_SOURCE)
            return "failed"

        _set_progress(scan_id, STAGE_LOAD)
        check_size = source_kind != "upload"  # an upload was size checked when it arrived
        estate = load_estate(path, check_size)

        _set_progress(scan_id, STAGE_SAVE)
        rows = _save_resources(scan_id, estate)

        _set_progress(scan_id, STAGE_RULES)
        found = evaluate(rows)
        with engine.begin() as conn:
            replace_findings(conn, scan_id, found)

        def on_stage(name: str) -> None:
            _set_progress(scan_id, STAGE_TERRAFORM if name == "terraform" else STAGE_REPORT)

        run_pipeline(
            path,
            scan_output_dir(scan_id),
            generated_at=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
            on_stage=on_stage,
            check_size=check_size,
        )

        with engine.begin() as conn:
            done = conn.execute(
                text(
                    "UPDATE scans SET status = 'succeeded', progress_stage = :stage, progress_pct = 100, "
                    "finished_at = now() WHERE id = :id AND status = 'running'"
                ),
                {"id": scan_id, "stage": STAGE_DONE},
            ).rowcount
        if not done:
            raise ScanAborted()
        logger.info("scan %s succeeded", scan_id)
        return "succeeded"
    except ScanAborted:
        logger.info("scan %s stopped: it is no longer running", scan_id)
        return "aborted"
    except EstateError:
        logger.exception("scan %s: invalid estate", scan_id)
        fail_scan(scan_id, MSG_ESTATE)
        return "failed"
    except OperationalError:
        # The database itself hiccuped. Try once more, and if that was the last try, say it failed.
        job = get_current_job()  # None when called directly, outside the queue
        if job is None or job.retries_left:
            logger.exception("scan %s: database error, will retry", scan_id)
            _requeue(scan_id)
        else:
            logger.exception("scan %s: database error again, giving up", scan_id)
            try:
                fail_scan(scan_id, MSG_GENERIC)
            except Exception:
                logger.exception("scan %s: could not mark it failed; the sweeper will", scan_id)
        raise
    except Exception:
        logger.exception("scan %s failed", scan_id)
        fail_scan(scan_id, MSG_GENERIC)
        return "failed"


def _requeue(scan_id: int) -> None:
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "UPDATE scans SET status = 'queued', progress_stage = NULL, progress_pct = NULL "
                    "WHERE id = :id AND status = 'running'"
                ),
                {"id": scan_id},
            )
    except Exception:
        logger.exception("scan %s: could not put it back in the queue; the sweeper will fail it", scan_id)


def sweep_stuck_scans(
    running_minutes: int = STUCK_RUNNING_MINUTES, queued_minutes: int = STUCK_QUEUED_MINUTES
) -> int:
    """Fail scans that have been running or waiting far too long (a crashed or missing worker).
    Only scans made through the new API are touched. Returns how many were failed."""
    with engine.begin() as conn:
        result = conn.execute(
            text(
                "UPDATE scans SET status = 'failed', error_message = :msg, finished_at = now() "
                "WHERE source_kind IS NOT NULL AND ("
                "  (status = 'running' AND started_at < now() - make_interval(mins => :run)) "
                "  OR (status = 'queued' AND queued_at < now() - make_interval(mins => :que)))"
            ),
            {"msg": MSG_STUCK, "run": running_minutes, "que": queued_minutes},
        )
        return result.rowcount


def sweep_old_uploads(hours: int = UPLOAD_KEEP_HOURS) -> int:
    """Delete uploaded files that no scan used and that are older than `hours`. Returns how many."""
    with engine.begin() as conn:
        return conn.execute(
            text(
                "DELETE FROM estate_uploads u WHERE u.created_at < now() - make_interval(hours => :h) "
                "AND NOT EXISTS (SELECT 1 FROM scans s WHERE s.upload_id = u.id)"
            ),
            {"h": hours},
        ).rowcount
