"""Copy a snapshot of the demo output into site/public/data for the showcase website.

Run it only after:  python -m scripts.run_demo
It reads files from build/demo (and sample/estate.json), checks every file for anything that
looks like a secret, checks sizes, and only then writes. Nothing is written if any check fails.
The data is invented sample data. The site never runs the pipeline.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

MAX_BYTES = 2 * 1024 * 1024
LAYER_NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,40}$")

# (name, pattern). Patterns are deliberately broad: a false alarm only stops an export.
SECRET_PATTERNS = [
    ("password assignment", re.compile(r"password\s*[=:]\s*\S", re.IGNORECASE)),
    ("AWS access key id", re.compile(r"\b(AKIA|ASIA)[0-9A-Z]{12,}")),
    ("AWS secret key name", re.compile(r"aws_secret_access_key", re.IGNORECASE)),
    ("API key starting sk-", re.compile(r"\bsk-[A-Za-z0-9_-]{8,}")),
    ("URL with credentials", re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s/:@]+:[^\s/@]+@")),
    ("private key block", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
]


class ExportError(Exception):
    pass


def find_secrets(text: str) -> list[str]:
    """Names of the secret patterns found in the text (never the matched text itself)."""
    return [name for name, pattern in SECRET_PATTERNS if pattern.search(text)]


def _layers(demo: Path) -> list[str]:
    root = demo / "terraform" / "current"
    if not root.is_dir():
        raise ExportError(f"{root} is missing. Run: python -m scripts.run_demo")
    names = sorted(p.name for p in root.iterdir() if (p / "main.tf").is_file())
    for name in names:
        if not LAYER_NAME.match(name):
            raise ExportError(f"refusing an unexpected layer folder name: {name!r}")
    if not names:
        raise ExportError("no Terraform layers found. Run: python -m scripts.run_demo")
    return names


def plan_files(demo: Path, estate: Path) -> dict[str, Path]:
    """Served path (inside data/) -> source file."""
    files = {
        "report.json": demo / "report.json",
        "estate.json": estate,
        "terraform/fixes.diff": demo / "terraform" / "fixes.diff",
        "terraform/GAPS.txt": demo / "terraform" / "GAPS.txt",
    }
    for mode in ("current", "proposed"):
        files[f"terraform/{mode}/APPLY_ORDER.md"] = demo / "terraform" / mode / "APPLY_ORDER.md"
        for layer in _layers(demo):
            files[f"terraform/{mode}/{layer}/main.tf"] = demo / "terraform" / mode / layer / "main.tf"
    return files


def _git_commit(root: Path) -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True, timeout=10
        )
        return out.stdout.strip() if out.returncode == 0 and out.stdout.strip() else "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def export(demo: Path, estate: Path, dest: Path, root: Path, now: datetime | None = None) -> dict:
    if dest.name != "data":
        raise ExportError("the destination folder must be named 'data'")
    planned = plan_files(demo, estate)

    contents: dict[str, bytes] = {}
    problems = []
    for served, source in planned.items():
        if not source.is_file():
            problems.append(f"missing: {source}")
            continue
        raw = source.read_bytes()
        if len(raw) > MAX_BYTES:
            problems.append(f"{served}: {len(raw)} bytes is over the {MAX_BYTES} byte limit")
            continue
        found = find_secrets(raw.decode("utf-8", errors="replace"))
        if found:
            problems.append(f"{served}: looks like it contains a secret ({', '.join(found)})")
            continue
        contents[served] = raw
    if problems:
        raise ExportError("Nothing was exported.\n  " + "\n  ".join(problems))

    try:
        report = json.loads(contents["report.json"])
        json.loads(contents["estate.json"])
    except json.JSONDecodeError as exc:
        raise ExportError(f"Nothing was exported. A JSON file is not valid JSON: {exc}")

    stamp = (now or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest = {
        "data_source": "sample",
        "generated_at": stamp,
        "git_commit": _git_commit(root),
        "report_generated_at": report.get("generated_at", "") if isinstance(report, dict) else "",
        "files": sorted(contents),
    }

    if dest.exists():
        shutil.rmtree(dest)
    for served, raw in contents.items():
        target = dest / served
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)
    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Copy the demo output into site/public/data.")
    parser.add_argument("--demo", default="build/demo")
    parser.add_argument("--estate", default="sample/estate.json")
    parser.add_argument("--dest", default="site/public/data")
    args = parser.parse_args()
    try:
        manifest = export(Path(args.demo), Path(args.estate), Path(args.dest), Path.cwd())
    except ExportError as exc:
        print(exc)
        return 1
    print("SAMPLE DATA - exported for the showcase site.")
    print(f"Wrote {len(manifest['files'])} files and manifest.json to {args.dest}")
    print(f"Commit: {manifest['git_commit']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
