import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from app.pipeline import run_pipeline
from scripts import export_showcase as ex

SAMPLE = Path(__file__).parent.parent / "sample" / "estate.json"
ROOT = Path(__file__).parent.parent
NOW = datetime(2026, 1, 2, 3, 4, 5, tzinfo=timezone.utc)


@pytest.fixture(scope="module")
def demo_dir(tmp_path_factory):
    out = tmp_path_factory.mktemp("demo")
    run_pipeline(SAMPLE, out, generated_at="test run")
    return out


@pytest.fixture()
def demo(demo_dir, tmp_path):
    """A fresh copy per test, so a test may edit files."""
    import shutil

    copy = tmp_path / "demo"
    shutil.copytree(demo_dir, copy)
    return copy


def run_export(demo, tmp_path):
    return ex.export(demo, SAMPLE, tmp_path / "out" / "data", ROOT, now=NOW)


def test_export_copies_the_expected_files_and_writes_a_manifest(demo, tmp_path):
    manifest = run_export(demo, tmp_path)
    data = tmp_path / "out" / "data"
    for name in [
        "report.json", "estate.json", "terraform/fixes.diff", "terraform/GAPS.txt",
        "terraform/current/APPLY_ORDER.md", "terraform/proposed/APPLY_ORDER.md",
        "terraform/current/shared/main.tf", "terraform/proposed/website/main.tf",
        "terraform/current/billing/main.tf", "manifest.json",
    ]:
        assert (data / name).is_file(), name
    saved = json.loads((data / "manifest.json").read_text(encoding="utf-8"))
    assert saved == manifest
    assert saved["data_source"] == "sample"
    assert saved["generated_at"] == "2026-01-02T03:04:05Z"
    assert saved["git_commit"]
    assert saved["report_generated_at"] == "test run"


@pytest.mark.parametrize(
    "text",
    [
        "db_password = hunter2",
        "PASSWORD=abc",
        "key AKIAIOSFODNN7EXAMPLE here",
        "token sk-abcdefghijklmnop",
        "postgresql://admin:s3cret@db.example.com/app",
        "-----BEGIN RSA PRIVATE KEY-----",
        "aws_secret_access_key = x",
    ],
)
def test_secret_like_text_is_detected(text):
    assert ex.find_secrets(text)


@pytest.mark.parametrize(
    "text",
    ["password_policy_note", "risk-based sorting", "https://aws.amazon.com/ebs/", "ask about it"],
)
def test_ordinary_text_is_not_flagged(text):
    assert ex.find_secrets(text) == []


def test_a_secret_in_any_file_stops_the_whole_export(demo, tmp_path):
    (demo / "terraform" / "current" / "shared" / "main.tf").write_text(
        'password = "hunter2"\n', encoding="utf-8"
    )
    with pytest.raises(ex.ExportError) as err:
        run_export(demo, tmp_path)
    assert "secret" in str(err.value)
    assert "hunter2" not in str(err.value)  # the message names the pattern, never the secret
    assert not (tmp_path / "out" / "data").exists()  # nothing was written


def test_a_file_over_2_mb_is_refused(demo, tmp_path):
    (demo / "terraform" / "GAPS.txt").write_bytes(b"x" * (2 * 1024 * 1024 + 1))
    with pytest.raises(ex.ExportError, match="limit"):
        run_export(demo, tmp_path)
    assert not (tmp_path / "out" / "data").exists()


def test_a_missing_file_is_reported(demo, tmp_path):
    (demo / "report.json").unlink()
    with pytest.raises(ex.ExportError, match="missing"):
        run_export(demo, tmp_path)


def test_missing_demo_folder_says_to_run_the_demo(tmp_path):
    with pytest.raises(ex.ExportError, match="run_demo"):
        ex.export(tmp_path / "nope", SAMPLE, tmp_path / "out" / "data", ROOT)


def test_invalid_json_is_refused(demo, tmp_path):
    (demo / "report.json").write_text("{not json", encoding="utf-8")
    with pytest.raises(ex.ExportError, match="JSON"):
        run_export(demo, tmp_path)


def test_destination_must_be_named_data(demo, tmp_path):
    with pytest.raises(ex.ExportError, match="data"):
        ex.export(demo, SAMPLE, tmp_path / "elsewhere", ROOT)


def test_unexpected_layer_folder_name_is_refused(demo, tmp_path):
    bad = demo / "terraform" / "current" / "Bad Name"
    bad.mkdir()
    (bad / "main.tf").write_text("# x\n", encoding="utf-8")
    with pytest.raises(ex.ExportError, match="layer"):
        run_export(demo, tmp_path)


def test_exported_report_keeps_the_pinned_numbers(demo, tmp_path):
    run_export(demo, tmp_path)
    report = json.loads((tmp_path / "out" / "data" / "report.json").read_text(encoding="utf-8"))
    assert report["summary"]["resources_checked"] == 15
    assert report["summary"]["findings"] == 13
