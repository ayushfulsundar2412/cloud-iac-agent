"""Small database helpers shared by the API and the worker."""
import json

from sqlalchemy import text
from sqlalchemy.engine import Connection


def replace_findings(conn: Connection, scan_id: int, found) -> None:
    """Replace a scan's findings with `found`, in the caller's transaction."""
    conn.execute(text("DELETE FROM findings WHERE scan_id = :sid"), {"sid": scan_id})
    if not found:
        return
    conn.execute(
        text(
            "INSERT INTO findings "
            "(scan_id, resource_id, rule_id, severity, category, title, detail) "
            "VALUES (:sid, :rid, :rule, :sev, :cat, :title, CAST(:detail AS JSONB))"
        ),
        [
            {
                "sid": scan_id,
                "rid": f.resource_id,
                "rule": f.rule_id,
                "sev": f.severity,
                "cat": f.category,
                "title": f.title,
                "detail": json.dumps(f.detail),
            }
            for f in found
        ],
    )
