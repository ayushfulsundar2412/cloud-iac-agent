import json
from pathlib import Path

import pytest

from app.pipeline import run_pipeline
from dashboard import view

SAMPLE = Path(__file__).parent.parent / "sample" / "estate.json"


@pytest.fixture(scope="module")
def out(tmp_path_factory):
    folder = tmp_path_factory.mktemp("dash")
    run_pipeline(SAMPLE, folder, generated_at="test run")
    return folder


@pytest.fixture(scope="module")
def report(out):
    return view.load_report(out)


def item_for(report, rule_id):
    return next(i for i in report["findings"] if i["rule_id"] == rule_id)


def write(folder, text):
    (folder / "report.json").write_text(text, encoding="utf-8")


# loading
def test_a_missing_report_gives_none(tmp_path):
    assert view.load_report(tmp_path) is None


def test_the_real_report_loads(report):
    assert report["summary"]["findings"] == 13
    assert len(report["findings"]) == 13


@pytest.mark.parametrize(
    "text, expected",
    [
        ("{nope", "not valid JSON"),
        ("[]", "must contain an object"),
        ('{"scan": {}}', "missing 'summary'"),
    ],
)
def test_broken_reports_are_rejected(tmp_path, text, expected):
    write(tmp_path, text)
    with pytest.raises(view.ReportError, match=expected):
        view.load_report(tmp_path)


def test_an_incomplete_finding_is_rejected(tmp_path, report):
    broken = json.loads(json.dumps(report))
    del broken["findings"][0]["title"]
    write(tmp_path, json.dumps(broken))
    with pytest.raises(view.ReportError, match="finding 1 is incomplete"):
        view.load_report(tmp_path)


def test_an_unknown_severity_is_rejected(tmp_path, report):
    broken = json.loads(json.dumps(report))
    broken["findings"][0]["severity"] = "urgent"
    write(tmp_path, json.dumps(broken))
    with pytest.raises(view.ReportError, match="unknown severity"):
        view.load_report(tmp_path)


def test_an_oversized_report_is_rejected(tmp_path, report, monkeypatch):
    write(tmp_path, json.dumps(report))
    monkeypatch.setattr("dashboard.view.MAX_REPORT_BYTES", 10)
    with pytest.raises(view.ReportError, match="too large"):
        view.load_report(tmp_path)


# text helpers
@pytest.mark.parametrize(
    "value, expected",
    [("[x](http://e) <b>hi</b>", "x(http://e) bhi/b"), ("a\n\nb", "a b"), (None, "None")],
)
def test_clean_removes_markup_and_flattens_lines(value, expected):
    assert view.clean(value) == expected


def test_clean_caps_the_length():
    assert len(view.clean("a" * 400)) == 300
    assert view.clean("a" * 400).endswith("...")


@pytest.mark.parametrize("value, expected", [(43.65, "$43.65"), (1234.5, "$1,234.50"), (0, "$0.00")])
def test_money(value, expected):
    assert view.money(value) == expected


@pytest.mark.parametrize(
    "savings, headline, caption",
    [
        ({"cost_findings": 0, "estimated": 0, "includes_upper_bounds": False, "total_usd": 0},
         "No cost findings", "Nothing wasteful was found"),
        ({"cost_findings": 2, "estimated": 0, "includes_upper_bounds": False, "total_usd": 0},
         "Not estimated", "No cost finding had the data and a known price"),
        ({"cost_findings": 2, "estimated": 2, "includes_upper_bounds": False, "total_usd": 13.65},
         "$13.65 per month", "Estimated from 2 of 2 cost findings, using published list prices"),
        ({"cost_findings": 5, "estimated": 5, "includes_upper_bounds": True, "total_usd": 43.65},
         "up to $43.65 per month", "Estimated from 5 of 5 cost findings, using published list prices"),
    ],
)
def test_savings_wording(savings, headline, caption):
    assert view.savings_headline(savings) == headline
    assert view.savings_caption(savings) == caption


def test_the_real_report_headline_says_up_to(report):
    assert view.savings_headline(report["summary"]["savings"]) == "up to $43.65 per month"


# findings
def test_filtering_by_severity_and_category(report):
    findings = report["findings"]
    both = ["risk", "cost"]
    assert len(view.filter_findings(findings, ["high"], both)) == 4
    assert len(view.filter_findings(findings, ["high", "medium", "low"], ["cost"])) == 5
    assert view.filter_findings(findings, [], both) == []
    assert view.filter_findings(findings, ["high", "medium", "low"], []) == []


def test_filtering_keeps_the_original_order(report):
    shown = view.filter_findings(report["findings"], ["medium", "low"], ["risk", "cost"])
    original = [f for f in report["findings"] if f in shown]
    assert shown == original


@pytest.mark.parametrize(
    "res, expected",
    [
        ({"id": 1, "aws_id": "sg-1", "type": "security_group", "name": "open-ssh"},
         "open-ssh | security_group | risk"),
        ({"id": 1, "aws_id": "sg-1", "type": "security_group", "name": None},
         "sg-1 | security_group | risk"),
        ({"id": 1, "aws_id": None, "type": "security_group", "name": None},
         "1 | security_group | risk"),
    ],
)
def test_caption_names_the_resource(res, expected):
    item = {"severity": "high", "category": "risk", "title": "T", "resource": res}
    assert view.finding_caption(item) == expected
    assert view.finding_title(item) == "HIGH | T"


def test_costs_show_method_source_and_upper_bounds(report):
    disk = view.detail_lines(item_for(report, "ebs-unattached"))
    assert "Estimated saving: $20.00 per month" in disk
    assert any(line.startswith("Method: ") for line in disk)
    assert any(line.startswith("Source: https://aws.amazon.com/") for line in disk)
    assert "Estimated saving: up to $10.00 per month" in view.detail_lines(item_for(report, "snapshot-old"))


def test_risks_show_the_fix_status_and_no_price(report):
    lines = view.detail_lines(item_for(report, "sg-admin-open"))
    assert any(line.startswith("Terraform fix: proposed.") for line in lines)
    assert not any("Estimated saving" in line for line in lines)
    assert any(line.startswith("Terraform fix: needs a person.")
               for line in view.detail_lines(item_for(report, "sg-db-ports-open")))


def test_a_cost_without_an_estimate_says_so():
    item = {"severity": "low", "category": "cost", "title": "T", "estimate": None,
            "resource": {"id": 1}, "evidence": "e", "why_it_matters": "w", "suggested_fix": "f"}
    assert any("not estimated" in line for line in view.detail_lines(item))


def test_markup_in_evidence_cannot_reach_the_page():
    item = {"severity": "high", "category": "risk", "title": "T", "resource": {"id": 1},
            "evidence": "<script>alert(1)</script> [x](http://evil.example)",
            "why_it_matters": "w", "suggested_fix": "f"}
    joined = " ".join(view.detail_lines(item))
    assert "<" not in joined and "[" not in joined


def test_every_severity_has_a_colour():
    assert set(view.SEVERITY_COLOURS) == set(view.SEVERITY_ORDER)


# diff
def test_diff_lines_are_classified():
    text = "--- current/a\n+++ proposed/a\n@@ -1 +1 @@\n unchanged\n-old\n+new\n"
    kinds = [kind for kind, _ in view.diff_lines(text)[0]]
    assert kinds == ["file", "file", "hunk", "context", "remove", "add"]


def test_a_long_diff_is_cut_and_flagged(monkeypatch):
    monkeypatch.setattr("dashboard.view.MAX_DIFF_LINES", 2)
    lines, truncated = view.diff_lines("a\nb\nc\nd\n")
    assert len(lines) == 2 and truncated is True


def test_a_short_diff_is_not_flagged():
    assert view.diff_lines("+x\n")[1] is False


def test_the_real_diff_loads(out):
    assert "+++ proposed/shared/main.tf" in view.load_diff(out)


def test_a_missing_diff_is_empty(tmp_path):
    assert view.load_diff(tmp_path) == ""


def test_an_oversized_diff_is_rejected(out, monkeypatch):
    monkeypatch.setattr("dashboard.view.MAX_DIFF_BYTES", 10)
    with pytest.raises(view.ReportError, match="too large"):
        view.load_diff(out)


# coverage and notes
def test_coverage_lines_say_what_could_not_be_checked(report):
    lines = view.coverage_lines(report)
    assert "Fully checked: 13 resources" in lines
    assert "Partly checked: legacy-sg is missing inbound" in lines
    assert "No rules yet for type: vpc (1)" in lines
    assert sum(line.startswith("Terraform gap:") for line in lines) == 7


def test_the_notes_keep_the_honesty_labels():
    assert len(view.NOTES) == 3
    assert all(view.NOTES)
    assert any("estimates" in note for note in view.NOTES)