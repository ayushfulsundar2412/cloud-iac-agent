"""The EC2 mapper, on hand-made answers. These follow the AWS documentation; they are not
real responses, so the sandbox scan still has to confirm them."""
import json
from datetime import datetime, timezone

import pytest

from app.estate import parse_estate
from app.pipeline import run_pipeline
from app.scanning.ec2 import map_instances

SCANNED_AT = datetime(2026, 3, 1, 12, 0, tzinfo=timezone.utc)
WEB_1 = "i-0a1b2c3d4e5f00001"  # a made-up instance id


def instance(**changes) -> dict:
    """A safe, running, private server. Tests change only what they are about."""
    base = {
        "InstanceId": WEB_1,
        "ImageId": "ami-0123456789abcdef0",
        "InstanceType": "t3.micro",
        "State": {"Code": 16, "Name": "running"},
        "StateTransitionReason": "",
        "MetadataOptions": {"HttpTokens": "required", "HttpEndpoint": "enabled"},
        "Tags": [{"Key": "Name", "Value": "web-1"}, {"Key": "app", "Value": "website"}],
    }
    base.update(changes)
    return base


def page(*instances) -> dict:
    return {"Reservations": [{"OwnerId": "123456789012", "Instances": list(instances)}]}


def one_row(**changes) -> dict:
    rows, problems = map_instances([page(instance(**changes))], SCANNED_AT)
    assert problems == []
    return rows[0]


def estate(rows) -> dict:
    return {"scan": {"account_id": "123456789012", "region": "us-east-1"}, "resources": rows}


def test_a_safe_server_becomes_an_estate_row():
    assert one_row() == {
        "key": WEB_1,
        "resource_type": "ec2_instance",
        "resource_id": WEB_1,
        "name": "web-1",
        "app": "website",
        "config": {
            "ami": "ami-0123456789abcdef0",
            "instance_type": "t3.micro",
            "state": "running",
            "metadata_http_tokens": "required",
            "metadata_http_endpoint": "enabled",
            "public_ip": False,
        },
    }


def test_risky_settings_are_written_out():
    config = one_row(
        MetadataOptions={"HttpTokens": "optional", "HttpEndpoint": "disabled"},
        PublicIpAddress="203.0.113.10",
    )["config"]
    assert config["metadata_http_tokens"] == "optional"
    assert config["metadata_http_endpoint"] == "disabled"
    assert config["public_ip"] is True


def test_missing_settings_stay_unknown():
    row = one_row(MetadataOptions=None, State=None, ImageId=None, Tags=None)
    assert row["config"] == {"instance_type": "t3.micro"}
    assert row["name"] is None
    assert row["app"] == "shared"


def test_a_stopped_server_without_an_address_is_unknown_not_private():
    assert "public_ip" not in one_row(State={"Name": "stopped"})["config"]


def test_an_address_on_a_network_interface_counts():
    interfaces = [{"Association": {"PublicIp": "203.0.113.11"}}]
    config = one_row(State={"Name": "stopped"}, NetworkInterfaces=interfaces)["config"]
    assert config["public_ip"] is True


def test_days_stopped_come_from_the_stop_time():
    row = one_row(
        State={"Name": "stopped"},
        StateTransitionReason="User initiated (2026-01-01 12:00:00 GMT)",
    )
    assert row["config"]["stopped_days"] == 59


@pytest.mark.parametrize(
    "reason",
    [
        "",
        "User initiated",
        "User initiated (2026-13-45 99:00:00 GMT)",  # not a real date
        "User initiated (2027-01-01 00:00:00 GMT)",  # after the scan
        None,
    ],
)
def test_an_unreadable_stop_time_is_unknown(reason):
    row = one_row(State={"Name": "stopped"}, StateTransitionReason=reason)
    assert "stopped_days" not in row["config"]


def test_a_running_server_has_no_stopped_days():
    row = one_row(StateTransitionReason="User initiated (2026-01-01 12:00:00 GMT)")
    assert "stopped_days" not in row["config"]


@pytest.mark.parametrize("state", ["terminated", "shutting-down"])
def test_deleted_servers_are_left_out(state):
    assert map_instances([page(instance(State={"Name": state}))], SCANNED_AT) == ([], [])


def test_pages_are_joined_and_repeats_counted_once():
    second = instance(InstanceId="i-0a1b2c3d4e5f00002")
    rows, _ = map_instances([page(instance()), page(instance(), second)], SCANNED_AT)
    assert [row["key"] for row in rows] == ["i-0a1b2c3d4e5f00001", "i-0a1b2c3d4e5f00002"]


def test_unreadable_entries_are_reported_without_repeating_their_text():
    bad = instance(InstanceId="NOT AN ID secret-text")
    rows, problems = map_instances([page(bad, "junk"), {"oops": 1}], SCANNED_AT)
    assert rows == []
    assert problems == [
        "page 1, instance 1: no usable instance id",
        "page 1, instance 2: no usable instance id",
        "page 2: no list of reservations",
    ]


@pytest.mark.parametrize(
    "tag, layer",
    [("Billing API", "billing-api"), ("  ", "shared"), ("../..", "shared"), ("a" * 80, "a" * 50)],
)
def test_the_app_tag_becomes_a_safe_folder_name(tag, layer):
    assert one_row(Tags=[{"Key": "app", "Value": tag}])["app"] == layer


def test_secrets_are_never_copied():
    loaded = instance(
        UserData="PLANTED-user-data",
        KeyName="PLANTED-key-name",
        PrivateIpAddress="10.0.0.99",
        PublicIpAddress="203.0.113.99",
        StateReason={"Message": "PLANTED-reason"},
        Tags=[
            {"Key": "Name", "Value": "web-1"},
            {"Key": "db_password", "Value": "PLANTED-tag-secret"},
        ],
    )
    output = json.dumps(map_instances([page(loaded)], SCANNED_AT))
    for secret in ("PLANTED", "10.0.0.99", "203.0.113.99", "db_password"):
        assert secret not in output


def test_the_rows_become_terraform(tmp_path):
    risky = instance(MetadataOptions={"HttpTokens": "optional", "HttpEndpoint": "enabled"})
    rows, _ = map_instances([page(risky)], SCANNED_AT)
    assert parse_estate(estate(rows))["resources"][0]["app"] == "website"

    path = tmp_path / "estate.json"
    path.write_text(json.dumps(estate(rows)), encoding="utf-8")
    run_pipeline(path, tmp_path / "out")

    terraform = tmp_path / "out" / "terraform"
    assert "i-0a1b2c3d4e5f00001" in (terraform / "current" / "website" / "main.tf").read_text(encoding="utf-8")
    assert 'http_tokens = "required"' in (terraform / "proposed" / "website" / "main.tf").read_text(encoding="utf-8")


def test_network_and_role_facts_are_kept():
    config = one_row(
        SubnetId="subnet-0abc",
        SecurityGroups=[{"GroupId": "sg-0aaa", "GroupName": "web"}, {"GroupId": "sg-0bbb"}],
        IamInstanceProfile={"Arn": "arn:aws:iam::123456789012:instance-profile/team/web-role"},
        SourceDestCheck=False,
    )["config"]
    assert config["subnet_id"] == "subnet-0abc"
    assert config["security_group_ids"] == ["sg-0aaa", "sg-0bbb"]
    assert config["iam_instance_profile"] == "web-role"  # the name, without the account number
    assert config["source_dest_check"] is False


@pytest.mark.parametrize(
    "changes, expected",
    [
        ({"Tags": [{"Key": "aws:autoscaling:groupName", "Value": "web-asg"}]}, "auto scaling"),
        ({"InstanceLifecycle": "spot"}, "spot"),
        ({"InstanceLifecycle": "scheduled"}, None),
        ({}, None),
    ],
)
def test_servers_that_aws_manages_are_labelled(changes, expected):
    assert one_row(**changes)["config"].get("managed_by") == expected
