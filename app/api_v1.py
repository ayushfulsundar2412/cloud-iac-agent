"""Routes under /api/v1. Errors always look like {"error": {"code", "message", "fields"}}."""
import json
import logging
import re
import time
from collections import Counter
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.database import engine
from app.estate import MAX_FILE_BYTES, EstateError, load_estate, parse_estate
from app.generation import generate_layers
from app.jobs import QueueUnavailable, enqueue_scan
from app.ordering import CycleError, LayerCycleError
from app.scan_runner import (
    MSG_NOT_QUEUED,
    SAMPLE_ESTATE,
    fail_scan,
    sweep_old_uploads,
    sweep_stuck_scans,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1")

TERMINAL = ("succeeded", "failed", "cancelled")
ADVISORY_LOCK_KEY = 41001  # makes "one active scan" safe when two requests arrive together


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, fields: dict | None = None):
        self.status, self.code, self.message, self.fields = status, code, message, fields or {}


def error_response(status: int, code: str, message: str, fields: dict | None = None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "fields": fields or {}}},
    )


def get_enqueuer():
    """A dependency so tests can swap the real queue for a fake one."""
    return enqueue_scan


class SampleScanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: Literal["sample"]


class UploadScanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: Literal["upload"]
    upload_id: UUID


ScanRequest = Annotated[SampleScanRequest | UploadScanRequest, Field(discriminator="source")]


SCAN_COLS = (
    "id, status, source_kind, region, progress_stage, progress_pct, "
    "queued_at, started_at, finished_at, error_message"
)


def _scan_dict(conn, row) -> dict:
    out = dict(row)
    out["counts"] = None
    if out["status"] == "succeeded":
        counts = conn.execute(
            text(
                "SELECT count(*) AS findings, "
                "count(*) FILTER (WHERE severity = 'high') AS high, "
                "count(*) FILTER (WHERE severity = 'medium') AS medium, "
                "count(*) FILTER (WHERE severity = 'low') AS low "
                "FROM findings WHERE scan_id = :id"
            ),
            {"id": out["id"]},
        ).mappings().one()
        resources = conn.execute(
            text("SELECT count(*) FROM resources WHERE scan_id = :id"), {"id": out["id"]}
        ).scalar_one()
        out["counts"] = {"resources": resources, **dict(counts)}
    for key in ("queued_at", "started_at", "finished_at"):
        out[key] = out[key].isoformat() if out[key] else None
    out["stage"] = out.pop("progress_stage")
    return out


MAX_STORED_UPLOADS = 500
ERROR_MESSAGE_LIMIT = 300
FIELD_PATH = re.compile(r"^'?((?:scan|resources|dependencies)(?:\[\d+\])?(?:\.[a-z_]+(?:\[\d+\])?)*)'?\s+(.*)$", re.DOTALL)


def _split_estate_error(message: str) -> tuple[str, str]:
    """'resources[3].key must be ...' -> ('resources[3].key', 'must be ...'); anything else -> ('file', message)."""
    m = FIELD_PATH.match(message)
    path, rest = (m.group(1), m.group(2)) if m else ("file", message)
    return path, rest[:ERROR_MESSAGE_LIMIT]


def _invalid_estate(path: str, message: str) -> ApiError:
    return ApiError(422, "invalid_estate", "The estate file is not valid.", {path: message})


def _check_and_store_estate(raw: bytes) -> dict:
    """Validate an uploaded estate and keep it for a scan. Runs in a worker thread."""
    try:
        data = json.loads(raw.decode("utf-8"))
    except UnicodeDecodeError:
        raise _invalid_estate("file", "must be UTF-8 text")
    except json.JSONDecodeError as exc:
        raise _invalid_estate("file", f"is not valid JSON: {exc.msg} at line {exc.lineno}")
    except RecursionError:
        raise _invalid_estate("file", "is nested too deeply")
    try:
        estate = parse_estate(data)
        # A dry run of the Terraform layers, so a file that passes here will not fail later in the worker.
        layered = generate_layers(estate["scan"]["region"], estate["resources"], estate["dependencies"])
    except EstateError as exc:
        path, message = _split_estate_error(str(exc))
        raise _invalid_estate(path, message)
    except (ValueError, CycleError, LayerCycleError) as exc:
        raise _invalid_estate("resources", str(exc)[:ERROR_MESSAGE_LIMIT])

    layers = [layer["layer"] for layer in layered.plan["apply_order"]]
    types = dict(sorted(Counter(r["resource_type"] for r in estate["resources"]).items()))
    sweep_old_uploads()
    with engine.begin() as conn:
        waiting = conn.execute(  # uploads a scan has used are history, not waiting
            text(
                "SELECT count(*) FROM estate_uploads u "
                "WHERE NOT EXISTS (SELECT 1 FROM scans s WHERE s.upload_id = u.id)"
            )
        ).scalar_one()
        if waiting >= MAX_STORED_UPLOADS:
            raise ApiError(429, "too_many_uploads", "Too many uploads are waiting. Try again later.")
        upload_id = conn.execute(
            text(
                "INSERT INTO estate_uploads (content, resource_count, layer_count) "
                "VALUES (CAST(:content AS JSONB), :resources, :layers) RETURNING id"
            ),
            {"content": json.dumps(data), "resources": len(estate["resources"]), "layers": len(layers)},
        ).scalar_one()
    return {"upload_id": str(upload_id), "resources": len(estate["resources"]), "layers": layers, "types": types}


@router.post("/estates/validate", status_code=201)
async def validate_estate(request: Request):
    """The body is the estate file's JSON text. Checked before it is kept; nothing is scanned yet."""
    if not (request.headers.get("content-type") or "").lower().startswith("application/json"):
        raise ApiError(415, "unsupported_media_type", "Send the file as application/json.")
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_FILE_BYTES:
        raise ApiError(413, "file_too_large", "The estate file is too large.")
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_FILE_BYTES:  # also covers requests that did not declare a length
            raise ApiError(413, "file_too_large", "The estate file is too large.")
        chunks.append(chunk)
    return await run_in_threadpool(_check_and_store_estate, b"".join(chunks))


@router.post("/scans", status_code=202)
def create_scan(body: ScanRequest, enqueue=Depends(get_enqueuer)):
    upload_id = None
    if body.source == "upload":
        upload_id = str(body.upload_id)
        with engine.connect() as conn:
            found = conn.execute(
                text("SELECT content -> 'scan' FROM estate_uploads WHERE id = :id"), {"id": upload_id}
            ).scalar()
        if found is None:
            raise ApiError(
                422, "upload_not_found", "That upload was not found or has expired.",
                {"upload_id": "Not found or expired. Upload the file again."},
            )
        estate = found  # already checked when it was uploaded
    else:
        estate = load_estate(SAMPLE_ESTATE)["scan"]  # the account and region of the invented sample
    sweep_stuck_scans()  # a scan left behind by a dead worker must not block new ones
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": ADVISORY_LOCK_KEY})
        active = conn.execute(
            text(
                "SELECT id FROM scans WHERE source_kind IS NOT NULL "
                "AND status IN ('queued', 'running') LIMIT 1"
            )
        ).scalar()
        if active is not None:
            raise ApiError(409, "scan_in_progress", "A scan is already queued or running. Wait for it to finish.")
        scan_id = conn.execute(
            text(
                "INSERT INTO scans (account_id, region, status, source_kind, upload_id, queued_at) "
                "VALUES (:acc, :reg, 'queued', :kind, :upload, now()) RETURNING id"
            ),
            {"acc": estate["account_id"], "reg": estate["region"], "kind": body.source, "upload": upload_id},
        ).scalar_one()
    # Queue only after the row is committed, so the worker can always find it.
    try:
        enqueue(scan_id)
    except QueueUnavailable:
        logger.exception("could not queue scan %s", scan_id)
        fail_scan(scan_id, MSG_NOT_QUEUED)
        raise ApiError(503, "queue_unavailable", MSG_NOT_QUEUED)
    return {"id": scan_id, "status": "queued"}


@router.get("/scans")
def list_scans(limit: int = Query(50, ge=1, le=100), cursor: int | None = Query(None, ge=1)):
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                f"SELECT {SCAN_COLS} FROM scans WHERE source_kind IS NOT NULL "
                "AND (CAST(:cursor AS INTEGER) IS NULL OR id < :cursor) ORDER BY id DESC LIMIT :n"
            ),
            {"cursor": cursor, "n": limit + 1},
        ).mappings().all()
        page = rows[:limit]
        items = [_scan_dict(conn, r) for r in page]
    return {"items": items, "next_cursor": str(page[-1]["id"]) if len(rows) > limit else None}


def _fetch(scan_id: int):
    with engine.connect() as conn:
        row = conn.execute(
            text(f"SELECT {SCAN_COLS} FROM scans WHERE id = :id AND source_kind IS NOT NULL"),
            {"id": scan_id},
        ).mappings().first()
        return _scan_dict(conn, row) if row else None


@router.get("/scans/{scan_id}")
def get_scan(scan_id: int):
    scan = _fetch(scan_id)
    if scan is None:
        raise ApiError(404, "not_found", "Scan not found.")
    return scan


_sleep = time.sleep  # replaced in tests


def scan_events(scan_id: int, poll_seconds: float = 1.0, max_seconds: int = 600, heartbeat_seconds: int = 15):
    """Server-Sent Events: one 'progress' event whenever status, stage or percent changes,
    a comment line every few seconds so proxies keep the connection open, and the stream ends
    when the scan finishes or after max_seconds (the browser then falls back to polling)."""
    last, elapsed, quiet = None, 0.0, 0.0
    while True:
        scan = _fetch(scan_id)
        if scan is None:
            yield 'event: gone\ndata: {}\n\n'
            return
        payload = {
            "status": scan["status"],
            "stage": scan["stage"],
            "progress_pct": scan["progress_pct"],
            "error_message": scan["error_message"],
        }
        if payload != last:
            yield f"event: progress\ndata: {json.dumps(payload)}\n\n"
            last, quiet = payload, 0.0
        if scan["status"] in TERMINAL:
            return
        if elapsed >= max_seconds:
            yield "event: timeout\ndata: {}\n\n"
            return
        _sleep(poll_seconds)
        elapsed += poll_seconds
        quiet += poll_seconds
        if quiet >= heartbeat_seconds:
            yield ": keep-alive\n\n"
            quiet = 0.0


@router.get("/scans/{scan_id}/events")
def scan_events_route(scan_id: int):
    if _fetch(scan_id) is None:
        raise ApiError(404, "not_found", "Scan not found.")
    return StreamingResponse(
        scan_events(scan_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
