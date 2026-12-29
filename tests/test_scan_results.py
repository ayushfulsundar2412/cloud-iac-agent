"""Read routes for a finished scan: report, Terraform files, zip. Needs Postgres like every test."""
import io
import json
import zipfile

import pytest
from sqlalchemy import text

from app.database import engine
from app.scan_runner import run_scan

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("db")]


@pytest.fixture(autouse=True)
def output_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("SCAN_OUTPUT_DIR", str(tmp_path / "scans"))
    return tmp_path / "scans"


def new_scan(status="queued") -> int:
    with engine.begin() as conn:
        return conn.execute(
            text(
                "INSERT INTO scans (account_id, region, status, source_kind) "
                "VALUES ('123456789012', 'us-east-1', :s, 'sample') RETURNING id"
            ),
            {"s": status},
        ).scalar_one()


@pytest.fixture
def done_scan() -> int:
    sid = new_scan()
    assert run_scan(sid) == "succeeded"
    return sid


def test_report_matches_the_pinned_numbers(client, done_scan):
    r = client.get(f"/api/v1/scans/{done_scan}/report")
    assert r.status_code == 200
    body = r.json()
    assert body["summary"]["resources_checked"] == 15
    assert body["summary"]["by_severity"] == {"high": 4, "medium": 5, "low": 4}
    assert body["summary"]["savings"]["total_usd"] == 43.65
    assert len(body["findings"]) == 13
    assert len(body["terraform"]["gaps"]) == 7


def test_report_markdown_is_a_download(client, done_scan):
    r = client.get(f"/api/v1/scans/{done_scan}/report.md")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/markdown")
    assert f"scan-{done_scan}-report.md" in r.headers["content-disposition"]
    assert r.text.startswith("# Cloud estate report")


def test_terraform_lists_layers_in_apply_order_and_gaps(client, done_scan):
    body = client.get(f"/api/v1/scans/{done_scan}/terraform").json()
    assert body["layers"] == ["shared", "website", "billing"]
    assert len(body["gaps"]) == 7 and "missing ami" in " ".join(body["gaps"])
    assert "current/shared/main.tf" in body["files"] and "proposed/billing/main.tf" in body["files"]
    assert "fixes.diff" in body["files"] and "GAPS.txt" in body["files"]
    assert "Apply order" in body["apply_order"]


def test_a_generated_file_can_be_read(client, done_scan):
    r = client.get(f"/api/v1/scans/{done_scan}/terraform/files", params={"path": "proposed/billing/main.tf"})
    assert r.status_code == 200
    assert r.json()["path"] == "proposed/billing/main.tf"
    assert "resource" in r.json()["text"]
    diff = client.get(f"/api/v1/scans/{done_scan}/terraform/files", params={"path": "fixes.diff"})
    assert diff.status_code == 200 and diff.json()["text"].startswith("--- current/")


@pytest.mark.parametrize(
    "path",
    [
        "../../report.json",
        "current/../../report.json",
        "current/shared/../../../report.json",
        "/etc/passwd",
        "C:/Windows/win.ini",
        "current\\shared\\main.tf",
        "current/shared/other.tf",
        "current/SHARED/main.tf",
        "current//main.tf",
        "current/shared/main.tf/",
        "report.json",
        "estate.json",
        "terraform/GAPS.txt",
        "current/shared/main.tf\x00.png",
        "",
    ],
)
def test_other_paths_are_refused(client, done_scan, path):
    r = client.get(f"/api/v1/scans/{done_scan}/terraform/files", params={"path": path})
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "invalid_path"


def test_a_valid_looking_but_missing_file_is_a_safe_404(client, done_scan):
    r = client.get(f"/api/v1/scans/{done_scan}/terraform/files", params={"path": "current/nolayer/main.tf"})
    assert r.status_code == 404 and r.json()["error"]["code"] == "files_gone"


def test_a_symlink_is_never_followed(client, done_scan, output_dir, tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("do not leak", encoding="utf-8")
    target = output_dir / str(done_scan) / "terraform" / "current" / "shared" / "main.tf"
    target.unlink()
    try:
        target.symlink_to(secret)
    except (OSError, NotImplementedError):
        pytest.skip("this account cannot create symlinks")
    r = client.get(f"/api/v1/scans/{done_scan}/terraform/files", params={"path": "current/shared/main.tf"})
    assert r.status_code == 404
    assert "do not leak" not in r.text


def test_zip_holds_only_generated_files(client, done_scan):
    r = client.get(f"/api/v1/scans/{done_scan}/terraform.zip")
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert "current/shared/main.tf" in names and "fixes.diff" in names
    assert not any(n.startswith(("/", "..")) or "estate" in n or "report" in n for n in names)


@pytest.mark.parametrize("status", ["queued", "running", "failed"])
def test_results_are_not_ready_until_a_scan_succeeds(client, status):
    sid = new_scan(status)
    for suffix in ("report", "report.md", "terraform", "terraform.zip"):
        r = client.get(f"/api/v1/scans/{sid}/{suffix}")
        assert r.status_code == 409 and r.json()["error"]["code"] == "not_ready"
    r = client.get(f"/api/v1/scans/{sid}/terraform/files", params={"path": "GAPS.txt"})
    assert r.status_code == 409


def test_unknown_scans_and_old_api_scans_are_404(client):
    assert client.get("/api/v1/scans/999999/report").status_code == 404
    assert client.get("/api/v1/scans/999999/terraform").json()["error"]["code"] == "not_found"
    with engine.begin() as conn:  # a scan made by the old API has no source_kind
        old = conn.execute(
            text("INSERT INTO scans (account_id, region, status) VALUES ('1', 'us-east-1', 'succeeded') RETURNING id")
        ).scalar_one()
    assert client.get(f"/api/v1/scans/{old}/report").status_code == 404


def test_a_succeeded_scan_whose_files_were_removed_says_so(client, done_scan, output_dir):
    (output_dir / str(done_scan) / "report.json").unlink()
    r = client.get(f"/api/v1/scans/{done_scan}/report")
    assert r.status_code == 404 and r.json()["error"]["code"] == "files_gone"


def test_a_large_report_can_still_be_read(client, done_scan, output_dir):
    report = output_dir / str(done_scan) / "report.json"
    body = json.loads(report.read_text(encoding="utf-8"))
    body["padding"] = "x" * 3_000_000  # a big estate makes a report well over 1 MB
    report.write_text(json.dumps(body), encoding="utf-8")
    assert client.get(f"/api/v1/scans/{done_scan}/report").status_code == 200
