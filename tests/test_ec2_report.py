"""From AWS-shaped answers through the mapper to the EC2 rules and the report."""
import json

from test_ec2_mapper import SCANNED_AT, estate, instance, page

from app.pipeline import run_pipeline
from app.scanning.ec2 import map_instances


def test_mapped_rows_reach_the_new_rules(tmp_path):
    public = instance(PublicIpAddress="203.0.113.10")
    stopped = instance(
        InstanceId="i-0a1b2c3d4e5f00002",
        State={"Name": "stopped"},
        StateTransitionReason="User initiated (2026-01-01 12:00:00 GMT)",
    )
    rows, _ = map_instances([page(public, stopped)], SCANNED_AT)
    path = tmp_path / "estate.json"
    path.write_text(json.dumps(estate(rows)), encoding="utf-8")

    report = run_pipeline(path, tmp_path / "out").report

    assert [f["rule_id"] for f in report["findings"]] == ["ec2-public-ip", "ec2-stopped-long"]
    assert report["findings"][1]["estimate"] is None  # disks are not scanned yet
