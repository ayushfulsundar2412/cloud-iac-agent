"""Read-only routes for what a finished scan produced: report, Terraform files, zip.

The files were written by the worker into this scan's own folder (see scan_runner.scan_output_dir).
The folder comes from the integer scan id. A file path from the browser is never joined to the
folder until it matches a strict pattern and resolves inside the folder (no symlinks, size capped).
"""
import io
import json
import logging
import re
import zipfile
from pathlib import Path

from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse, Response
from sqlalchemy import text

from app.api_v1 import ApiError
from app.database import engine
from app.scan_runner import scan_output_dir

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1")

# Only files our own worker wrote are read. A report is several times larger than the estate behind it.
MAX_FILE_READ_BYTES = 50_000_000
LAYER = r"[a-z0-9-]{1,63}"
# The only files a browser may ask for, relative to <scan folder>/terraform.
ALLOWED_PATH = re.compile(rf"^(?:(?:current|proposed)/(?:{LAYER}/main\.tf|APPLY_ORDER\.md)|fixes\.diff|GAPS\.txt)$")
ORDER_LINE = re.compile(rf"^\d+\. `({LAYER})`", re.MULTILINE)

NOT_READY = "The results are not ready. A scan has to finish successfully first."
FILES_GONE = "The files for this scan are no longer available."


def _require_succeeded(scan_id: int) -> Path:
    with engine.connect() as conn:
        status = conn.execute(
            text("SELECT status FROM scans WHERE id = :id AND source_kind IS NOT NULL"), {"id": scan_id}
        ).scalar()
    if status is None:
        raise ApiError(404, "not_found", "Scan not found.")
    if status != "succeeded":
        raise ApiError(409, "not_ready", NOT_READY)
    return scan_output_dir(scan_id)


def _read_text(path: Path, root: Path) -> str:
    """Read one regular file that really is inside `root`. Anything else is 'files gone'."""
    try:
        if path.is_symlink() or not path.is_file():
            raise ApiError(404, "files_gone", FILES_GONE)
        resolved = path.resolve()
        if not resolved.is_relative_to(root.resolve()):
            raise ApiError(404, "files_gone", FILES_GONE)
        if resolved.stat().st_size > MAX_FILE_READ_BYTES:
            raise ApiError(404, "files_gone", FILES_GONE)
        return resolved.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        logger.exception("could not read %s", path.name)
        raise ApiError(404, "files_gone", FILES_GONE)


def _terraform_files(terraform: Path) -> list[str]:
    """Allowed files that exist, in a stable order (current before proposed, then the extras)."""
    found = []
    for side in ("current", "proposed"):
        folder = terraform / side
        if not folder.is_dir():
            continue
        if (folder / "APPLY_ORDER.md").is_file():
            found.append(f"{side}/APPLY_ORDER.md")
        for layer in sorted(p.name for p in folder.iterdir() if p.is_dir()):
            candidate = f"{side}/{layer}/main.tf"
            if ALLOWED_PATH.match(candidate) and (folder / layer / "main.tf").is_file():
                found.append(candidate)
    for extra in ("fixes.diff", "GAPS.txt"):
        if (terraform / extra).is_file():
            found.append(extra)
    return found


@router.get("/scans/{scan_id}/report")
def get_report(scan_id: int):
    root = _require_succeeded(scan_id)
    raw = _read_text(root / "report.json", root)
    try:
        return JSONResponse(json.loads(raw))
    except json.JSONDecodeError:
        logger.exception("scan %s: report.json is not valid JSON", scan_id)
        raise ApiError(404, "files_gone", FILES_GONE)


@router.get("/scans/{scan_id}/report.md")
def get_report_markdown(scan_id: int):
    root = _require_succeeded(scan_id)
    body = _read_text(root / "report.md", root)
    return Response(
        body,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="scan-{int(scan_id)}-report.md"'},
    )


@router.get("/scans/{scan_id}/terraform")
def get_terraform(scan_id: int):
    root = _require_succeeded(scan_id)
    terraform = root / "terraform"
    files = _terraform_files(terraform)
    if not files:
        raise ApiError(404, "files_gone", FILES_GONE)
    apply_order = _read_text(terraform / "current" / "APPLY_ORDER.md", root)
    ordered = ORDER_LINE.findall(apply_order)
    on_disk = {f.split("/")[1] for f in files if f.endswith("/main.tf")}
    layers = [name for name in ordered if name in on_disk] + sorted(on_disk - set(ordered))
    gaps_text = _read_text(terraform / "GAPS.txt", root) if "GAPS.txt" in files else ""
    return {
        "layers": layers,
        "apply_order": apply_order,
        "gaps": [line for line in gaps_text.splitlines() if line.strip()],
        "files": files,
    }


@router.get("/scans/{scan_id}/terraform/files")
def get_terraform_file(scan_id: int, path: str = Query(..., max_length=200)):
    root = _require_succeeded(scan_id)
    if not ALLOWED_PATH.match(path):
        raise ApiError(422, "invalid_path", "That file path is not allowed.", {"path": "Not a generated file."})
    return {"path": path, "text": _read_text(root / "terraform" / path, root)}


@router.get("/scans/{scan_id}/terraform.zip")
def get_terraform_zip(scan_id: int):
    root = _require_succeeded(scan_id)
    terraform = root / "terraform"
    files = _terraform_files(terraform)
    if not files:
        raise ApiError(404, "files_gone", FILES_GONE)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for relative in files:
            archive.writestr(relative, _read_text(terraform / relative, root))
    return Response(
        buffer.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="scan-{int(scan_id)}-terraform.zip"'},
    )
