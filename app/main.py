import json
from typing import Literal
from app.findings import evaluate
from datetime import datetime, timezone
from app.reporting import build_report, llm_explainer, render_markdown

from app.ordering import CycleError, LayerCycleError, affected_by, creation_order, layer_plan
from fastapi import Depends, FastAPI, HTTPException,Response
from sqlalchemy import text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError
from app.schemas import (
    DependencyCreate, DependencyOut, ResourceCreate, ResourceOut, ScanCreate, ScanOut,AnalysisSummary,FindingOut
)
from app.database import get_conn
from app.schemas import ResourceCreate, ResourceOut, ScanCreate, ScanOut

import logging
from app import cache

from fastapi import Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api_v1 import ApiError, error_response, router as api_v1_router
from app.public_api import router as public_router
from app.scan_results import router as scan_results_router
from app.scan_store import replace_findings

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

app = FastAPI(title="Cloud IaC Agent")
app.include_router(api_v1_router)
app.include_router(scan_results_router)
app.include_router(public_router)


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError):
    return error_response(exc.status, exc.code, exc.message, exc.fields)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    if not request.url.path.startswith("/api/v1"):
        return await request_validation_exception_handler(request, exc)  # old routes keep FastAPI's shape
    fields = {".".join(str(p) for p in e["loc"][1:]) or "request": e["msg"] for e in exc.errors()}
    return error_response(422, "validation_error", "The request was not valid.", fields)

SCAN_COLS = "id, account_id, region, status, started_at"
RESOURCE_COLS = (
    "id, scan_id, resource_type, resource_id, name, app, config, monthly_cost_usd, created_at"
)


def get_scan_or_404(conn: Connection, scan_id: int) -> dict:
    row = conn.execute(
        text(f"SELECT {SCAN_COLS} FROM scans WHERE id = :id"), {"id": scan_id}
    ).mappings().first()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Scan {scan_id} not found")
    return dict(row)


@app.get("/health")
def health(conn: Connection = Depends(get_conn)):
    conn.execute(text("SELECT 1"))  # proves the database answers
    return {"status": "ok", "database": "connected"}


@app.post("/scans", response_model=ScanOut, status_code=201)
def create_scan(scan: ScanCreate, conn: Connection = Depends(get_conn)):
    row = conn.execute(
        text(
            "INSERT INTO scans (account_id, region, status, started_at) "
            "VALUES (:acc, :reg, 'running', now()) "
            f"RETURNING {SCAN_COLS}"
        ),
        {"acc": scan.account_id, "reg": scan.region},
    ).mappings().one()
    logger.info("scan created id=%s region=%s", row["id"], scan.region)
    return dict(row)


@app.get("/scans", response_model=list[ScanOut])
def list_scans(conn: Connection = Depends(get_conn)):
    rows = conn.execute(
        text(f"SELECT {SCAN_COLS} FROM scans ORDER BY id")
    ).mappings().all()
    return [dict(r) for r in rows]


@app.get("/scans/{scan_id}", response_model=ScanOut)
def get_scan(scan_id: int, conn: Connection = Depends(get_conn)):
    return get_scan_or_404(conn, scan_id)


@app.post("/scans/{scan_id}/resources", response_model=ResourceOut, status_code=201)
def add_resource(
    scan_id: int, resource: ResourceCreate, conn: Connection = Depends(get_conn)
):
    get_scan_or_404(conn, scan_id)
    row = conn.execute(
        text(
            "INSERT INTO resources "
            "(scan_id, resource_type, resource_id, name, app, config, monthly_cost_usd) "
            "VALUES (:sid, :rtype, :rid, :name, :app, CAST(:config AS JSONB), :cost) "
            f"RETURNING {RESOURCE_COLS}"
        ),
        {
            "sid": scan_id,
            "rtype": resource.resource_type,
            "rid": resource.resource_id,
            "name": resource.name,
            "app": resource.app,
            "config": json.dumps(resource.config),
            "cost": resource.monthly_cost_usd,
        },
    ).mappings().one()
    cache.delete(f"scan:{scan_id}:summary", f"scan:{scan_id}:creation-order")
    return dict(row)


@app.get("/scans/{scan_id}/resources", response_model=list[ResourceOut])
def list_resources(
    scan_id: int,
    resource_type: str | None = None,  # optional filter: ?resource_type=s3_bucket
    conn: Connection = Depends(get_conn),
):
    get_scan_or_404(conn, scan_id)
    query = f"SELECT {RESOURCE_COLS} FROM resources WHERE scan_id = :sid"
    params: dict = {"sid": scan_id}
    if resource_type:
        query += " AND resource_type = :rtype"
        params["rtype"] = resource_type
    rows = conn.execute(text(query + " ORDER BY id"), params).mappings().all()
    return [dict(r) for r in rows]  

DEP_COLS = "id, scan_id, from_resource_id, to_resource_id, relationship"


@app.post("/scans/{scan_id}/dependencies", response_model=DependencyOut, status_code=201)
def add_dependency(
    scan_id: int, dep: DependencyCreate, conn: Connection = Depends(get_conn)
):
    get_scan_or_404(conn, scan_id)
    if dep.from_resource_id == dep.to_resource_id:
        raise HTTPException(status_code=422, detail="A resource cannot depend on itself")

    found = conn.execute(
        text("SELECT id FROM resources WHERE scan_id = :sid AND id IN (:a, :b)"),
        {"sid": scan_id, "a": dep.from_resource_id, "b": dep.to_resource_id},
    ).all()
    if len(found) != 2:
        raise HTTPException(
            status_code=404, detail="Both resources must exist in this scan"
        )

    try:
        row = conn.execute(
            text(
                "INSERT INTO resource_dependencies "
                "(scan_id, from_resource_id, to_resource_id, relationship) "
                f"VALUES (:sid, :a, :b, :rel) RETURNING {DEP_COLS}"
            ),
            {
                "sid": scan_id,
                "a": dep.from_resource_id,
                "b": dep.to_resource_id,
                "rel": dep.relationship,
            },
        ).mappings().one()
    except IntegrityError:
        raise HTTPException(status_code=409, detail="This dependency already exists")
    cache.delete(f"scan:{scan_id}:creation-order")
    return dict(row)


@app.get("/scans/{scan_id}/dependencies", response_model=list[DependencyOut])
def list_dependencies(scan_id: int, conn: Connection = Depends(get_conn)):
    get_scan_or_404(conn, scan_id)
    rows = conn.execute(
        text(f"SELECT {DEP_COLS} FROM resource_dependencies WHERE scan_id = :sid ORDER BY id"),
        {"sid": scan_id},
    ).mappings().all()
    return [dict(r) for r in rows]

@app.get("/scans/{scan_id}/summary")
def scan_summary(scan_id: int, conn: Connection = Depends(get_conn)):
    key = f"scan:{scan_id}:summary"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    get_scan_or_404(conn, scan_id)
    rows = conn.execute(
        text(
            "SELECT resource_type, COUNT(*) AS n, "
            "COALESCE(SUM(monthly_cost_usd), 0) AS cost "
            "FROM resources WHERE scan_id = :sid GROUP BY resource_type"
        ),
        {"sid": scan_id},
    ).mappings().all()

    result = {
        "scan_id": scan_id,
        "resource_count": sum(r["n"] for r in rows),
        "total_monthly_cost_usd": float(sum(r["cost"] for r in rows)),
        "by_type": {r["resource_type"]: r["n"] for r in rows},
    }
    cache.set_json(key, result)
    return result

@app.get("/scans/{scan_id}/creation-order")
def get_creation_order(scan_id: int, conn: Connection = Depends(get_conn)):
    key = f"scan:{scan_id}:creation-order"
    cached = cache.get_json(key)
    if cached is not None:
        return cached

    get_scan_or_404(conn, scan_id)
    resources = conn.execute(
        text("SELECT id, resource_type, name FROM resources WHERE scan_id = :sid ORDER BY id"),
        {"sid": scan_id},
    ).mappings().all()
    edges = conn.execute(
        text(
            "SELECT from_resource_id, to_resource_id "
            "FROM resource_dependencies WHERE scan_id = :sid"
        ),
        {"sid": scan_id},
    ).all()

    try:
        order = creation_order(
            [r["id"] for r in resources], [(e[0], e[1]) for e in edges]
        )
    except CycleError as exc:
        logger.warning("cycle in scan %s: %s", scan_id, exc.stuck)
        raise HTTPException(status_code=409, detail=str(exc))

    by_id = {r["id"]: r for r in resources}
    result = [
        {
            "position": i + 1,
            "id": rid,
            "resource_type": by_id[rid]["resource_type"],
            "name": by_id[rid]["name"],
        }
        for i, rid in enumerate(order)
    ]
    cache.set_json(key, result)
    return result

@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    if request.url.path.startswith("/api/v1"):
        return error_response(500, "internal_error", "Something went wrong on our side.")
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})

@app.get("/scans/{scan_id}/resources/{resource_id}/impact")
def resource_impact(scan_id: int, resource_id: int, conn: Connection = Depends(get_conn)):
    get_scan_or_404(conn, scan_id)
    resources = conn.execute(
        text("SELECT id, resource_type, name FROM resources WHERE scan_id = :sid"),
        {"sid": scan_id},
    ).mappings().all()
    by_id = {r["id"]: r for r in resources}
    if resource_id not in by_id:
        raise HTTPException(
            status_code=404, detail=f"Resource {resource_id} not found in scan {scan_id}"
        )
    edges = conn.execute(
        text(
            "SELECT from_resource_id, to_resource_id "
            "FROM resource_dependencies WHERE scan_id = :sid"
        ),
        {"sid": scan_id},
    ).all()

    affected = affected_by(resource_id, [(e[0], e[1]) for e in edges])
    return {
        "resource_id": resource_id,
        "name": by_id[resource_id]["name"],
        "affected_count": len(affected),
        "affected": [
            {"id": rid, "resource_type": by_id[rid]["resource_type"], "name": by_id[rid]["name"]}
            for rid in affected
        ],
    }

@app.get("/scans/{scan_id}/layers")
def get_layers(scan_id: int, conn: Connection = Depends(get_conn)):
    get_scan_or_404(conn, scan_id)
    resources = conn.execute(
        text("SELECT id, app FROM resources WHERE scan_id = :sid ORDER BY id"),
        {"sid": scan_id},
    ).all()
    edges = conn.execute(
        text(
            "SELECT from_resource_id, to_resource_id "
            "FROM resource_dependencies WHERE scan_id = :sid"
        ),
        {"sid": scan_id},
    ).all()
    try:
        return layer_plan(
            [(r[0], r[1]) for r in resources], [(e[0], e[1]) for e in edges]
        )
    except LayerCycleError as exc:
        logger.warning("layer cycle in scan %s: %s", scan_id, exc.apps)
        raise HTTPException(status_code=409, detail=str(exc))

@app.post("/scans/{scan_id}/analyze", response_model=AnalysisSummary)
def analyze_scan(scan_id: int, conn: Connection = Depends(get_conn)):
    get_scan_or_404(conn, scan_id)
    rows = conn.execute(
        text("SELECT id, resource_type, config FROM resources WHERE scan_id = :sid ORDER BY id"),
        {"sid": scan_id},
    ).mappings().all()
    found = evaluate([dict(r) for r in rows])

    # replace the previous analysis, in the same transaction
    replace_findings(conn, scan_id, found)
    logger.info("scan %s analysed: %s findings", scan_id, len(found))
    return {
        "scan_id": scan_id,
        "resources_checked": len(rows),
        "findings": len(found),
        "by_severity": {s: sum(1 for f in found if f.severity == s) for s in ("high", "medium", "low")},
        "by_category": {c: sum(1 for f in found if f.category == c) for c in ("risk", "cost")},
    }


@app.get("/scans/{scan_id}/findings", response_model=list[FindingOut])
def list_findings(
    scan_id: int,
    severity: Literal["high", "medium", "low"] | None = None,
    category: Literal["risk", "cost"] | None = None,
    conn: Connection = Depends(get_conn),
):
    get_scan_or_404(conn, scan_id)
    query = (
        "SELECT f.id, f.scan_id, f.resource_id, r.name AS resource_name, r.resource_type, "
        "f.rule_id, f.severity, f.category, f.title, f.detail, f.created_at "
        "FROM findings f JOIN resources r ON r.id = f.resource_id WHERE f.scan_id = :sid"
    )
    params: dict = {"sid": scan_id}
    if severity:
        query += " AND f.severity = :sev"
        params["sev"] = severity
    if category:
        query += " AND f.category = :cat"
        params["cat"] = category
    query += (
        " ORDER BY CASE f.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, "
        "f.rule_id, f.resource_id"
    )
    rows = conn.execute(text(query), params).mappings().all()
    return [dict(r) for r in rows]

def _report_inputs(conn: Connection, scan_id: int):
    scan = get_scan_or_404(conn, scan_id)
    rows = conn.execute(
        text(
            "SELECT id, resource_type, resource_id, name, app, config "
            "FROM resources WHERE scan_id = :sid ORDER BY id"
        ),
        {"sid": scan_id},
    ).mappings().all()
    return scan, [dict(r) for r in rows]


def _stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


@app.get("/scans/{scan_id}/report")
def scan_report(scan_id: int, explain: bool = False, conn: Connection = Depends(get_conn)):
    scan, resources = _report_inputs(conn, scan_id)
    return build_report(
        scan, resources, explainer=llm_explainer if explain else None, generated_at=_stamp()
    )


@app.get("/scans/{scan_id}/report.md")
def scan_report_markdown(scan_id: int, explain: bool = False, conn: Connection = Depends(get_conn)):
    scan, resources = _report_inputs(conn, scan_id)
    report = build_report(
        scan, resources, explainer=llm_explainer if explain else None, generated_at=_stamp()
    )
    return Response(content=render_markdown(report), media_type="text/markdown; charset=utf-8")