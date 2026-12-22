import json
import re
from pathlib import Path

MAX_REPORT_BYTES = 5_000_000
MAX_DIFF_BYTES = 2_000_000
MAX_DIFF_LINES = 2000

SEVERITY_ORDER = ("high", "medium", "low")
CATEGORY_ORDER = ("risk", "cost")
SEVERITY_COLOURS = {"high": "red", "medium": "orange", "low": "blue-grey"}  # Quasar colour names

NOTES = (
    "Every finding comes from a fixed rule that fires only when a setting is explicitly the risky value. "
    "A missing setting is never counted as a problem.",
    "Dollar figures are estimates from published list prices for one region, each with its method, "
    "source and date. They are not taken from a bill.",
    "Terraform fixes are proposals. A person must review the diff and apply it.",
)

_FINDING_KEYS = ("rule_id", "severity", "category", "title", "resource", "evidence",
                 "why_it_matters", "suggested_fix")


class ReportError(ValueError):
    """report.json is missing parts or is not valid."""


# ---- loading ----

def load_report(out_dir):
    """The validated report dictionary, or None if no report has been written yet."""
    path = Path(out_dir) / "report.json"
    if not path.is_file():
        return None
    if path.stat().st_size > MAX_REPORT_BYTES:
        raise ReportError("report.json is too large")
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ReportError(f"report.json is not valid JSON ({exc.msg})") from exc
    _check_shape(data)
    return data


def _check_shape(data) -> None:
    if not isinstance(data, dict):
        raise ReportError("report.json must contain an object")
    for key, kind in (("scan", dict), ("summary", dict), ("findings", list), ("coverage", dict)):
        if not isinstance(data.get(key), kind):
            raise ReportError(f"report.json is missing '{key}'")
    summary = data["summary"]
    for key in ("resources_checked", "findings", "by_severity", "by_category", "savings"):
        if key not in summary:
            raise ReportError(f"report.json summary is missing '{key}'")
    for key in ("cost_findings", "estimated", "includes_upper_bounds", "total_usd"):
        if key not in summary["savings"]:
            raise ReportError(f"report.json savings is missing '{key}'")
    coverage = data["coverage"]
    if not (isinstance(coverage.get("partly_checked"), list)
            and isinstance(coverage.get("no_rules_for_type"), dict)
            and "fully_checked" in coverage):
        raise ReportError("report.json coverage is incomplete")
    for number, item in enumerate(data["findings"], start=1):
        if not (isinstance(item, dict) and all(key in item for key in _FINDING_KEYS)
                and isinstance(item["resource"], dict)):
            raise ReportError(f"finding {number} is incomplete")
        if item["severity"] not in SEVERITY_ORDER or item["category"] not in CATEGORY_ORDER:
            raise ReportError(f"finding {number} has an unknown severity or category")


def load_diff(out_dir) -> str:
    path = Path(out_dir) / "terraform" / "fixes.diff"
    if not path.is_file():
        return ""
    if path.stat().st_size > MAX_DIFF_BYTES:
        raise ReportError("fixes.diff is too large")
    return path.read_text(encoding="utf-8")


# ---- text helpers ----

def clean(value, limit: int = 300) -> str:
    """Single-line text with tag and link characters removed, and a length cap."""
    text = " ".join(re.sub(r"[<>\[\]`]", "", str(value)).split())
    return text if len(text) <= limit else text[: limit - 3] + "..."


def money(value) -> str:
    return f"${value:,.2f}"


def savings_headline(savings: dict) -> str:
    if savings["cost_findings"] == 0:
        return "No cost findings"
    if savings["estimated"] == 0:
        return "Not estimated"
    prefix = "up to " if savings["includes_upper_bounds"] else ""
    return f"{prefix}{money(savings['total_usd'])} per month"


def savings_caption(savings: dict) -> str:
    if savings["cost_findings"] == 0:
        return "Nothing wasteful was found"
    if savings["estimated"] == 0:
        return "No cost finding had the data and a known price"
    return (f"Estimated from {savings['estimated']} of {savings['cost_findings']} cost findings, "
            "using published list prices")


# ---- findings ----

def filter_findings(findings: list, severities, categories) -> list:
    return [f for f in findings if f["severity"] in severities and f["category"] in categories]


def _label(item: dict) -> str:
    res = item["resource"]
    return clean(res.get("name") or res.get("aws_id") or res.get("id") or "unknown")


def finding_title(item: dict) -> str:
    return f"{item['severity'].upper()} | {clean(item['title'])}"


def finding_caption(item: dict) -> str:
    res = item["resource"]
    return f"{_label(item)} | {clean(res.get('type', 'unknown'))} | {item['category']}"


def estimate_lines(item: dict) -> list[str]:
    estimate = item.get("estimate")
    if not estimate:
        return ["Estimated saving: not estimated (the size or type is missing, "
                "or there is no price for this region)"]
    bound = "up to " if estimate["upper_bound"] else ""
    return [
        f"Estimated saving: {bound}{money(estimate['monthly_usd'])} per month",
        f"Method: {clean(estimate['method'])}",
        f"Source: {clean(estimate['source'])} (prices as of {clean(estimate['as_of'])})",
    ]


def detail_lines(item: dict) -> list[str]:
    lines = [f"Evidence: {clean(item['evidence'])}"]
    if item.get("summary"):
        lines.append(f"In plain words: {clean(item['summary'])}")
    lines += [
        f"Why it matters: {clean(item['why_it_matters'])}",
        f"Suggested fix: {clean(item['suggested_fix'])}",
    ]
    fix = item.get("terraform_fix")
    if fix:
        lines.append(f"Terraform fix: {clean(fix['status'])}. {clean(fix['note'])}")
    if item["category"] == "cost":
        lines += estimate_lines(item)
    return lines


# ---- diff and coverage ----

def diff_lines(text: str):
    """The diff as (kind, line) pairs, and whether it was cut short."""
    result = []
    for number, line in enumerate(text.splitlines()):
        if number >= MAX_DIFF_LINES:
            return result, True
        if line.startswith(("+++", "---")):
            kind = "file"
        elif line.startswith("@@"):
            kind = "hunk"
        elif line.startswith("+"):
            kind = "add"
        elif line.startswith("-"):
            kind = "remove"
        else:
            kind = "context"
        result.append((kind, line))
    return result, False


def coverage_lines(report: dict) -> list[str]:
    coverage = report["coverage"]
    lines = [f"Fully checked: {coverage['fully_checked']} resources"]
    for part in coverage["partly_checked"]:
        name = clean(part.get("name") or part.get("id"))
        lines.append(f"Partly checked: {name} is missing {clean(', '.join(part.get('missing', [])))}")
    for kind, count in sorted(coverage["no_rules_for_type"].items()):
        lines.append(f"No rules yet for type: {clean(kind)} ({count})")
    for gap in (report.get("terraform") or {}).get("gaps", []):
        lines.append(f"Terraform gap: {clean(gap)}")
    return lines