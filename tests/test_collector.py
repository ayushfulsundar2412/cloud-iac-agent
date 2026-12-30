"""The collector against a pretend AWS (botocore's Stubber). Nothing here reaches AWS:
the clients are unsigned, and a call nobody prepared an answer for is an error."""
import json
from datetime import datetime, timezone

import boto3
import pytest
from botocore import UNSIGNED
from botocore.config import Config
from botocore.exceptions import NoCredentialsError
from botocore.stub import Stubber

from app.scanning.collector import (
    CLIENT_CONFIG,
    PAGE_SIZE,
    CollectError,
    boto_clients,
    collect_ec2,
)
from app.scanning.ec2 import map_instances

ACCOUNT = "123456789012"
SCANNED_AT = datetime(2026, 3, 1, tzinfo=timezone.utc)


class PretendAws:
    def __init__(self):
        self.clients, self.stubs = {}, {}
        self.sts = self.stub("sts", "us-east-1")
        self.home = self.stub("ec2", "us-east-1")

    def stub(self, service, region):
        if (service, region) not in self.stubs:
            client = boto3.client(service, region_name=region, config=Config(signature_version=UNSIGNED))
            self.clients[service, region] = client
            self.stubs[service, region] = Stubber(client)
            self.stubs[service, region].activate()
        return self.stubs[service, region]

    def make_client(self, service, region):
        return self.clients[service, region]

    def start(self, *regions):
        """Prepare the two opening answers."""
        self.sts.add_response(
            "get_caller_identity",
            {"Account": ACCOUNT, "Arn": "arn:aws:iam::123456789012:user/me", "UserId": "AIDAEXAMPLE"},
        )
        self.home.add_response(
            "describe_regions", {"Regions": [{"RegionName": name} for name in regions]}
        )

    def instances(self, region, *ids, next_token=None, token=None, tags=()):
        answer = {
            "Reservations": [
                {
                    "Instances": [
                        {
                            "InstanceId": instance_id,
                            "State": {"Code": 16, "Name": "running"},
                            "LaunchTime": datetime(2026, 1, 1, tzinfo=timezone.utc),
                            "Tags": list(tags),
                        }
                        for instance_id in ids
                    ]
                }
            ]
        }
        if next_token:
            answer["NextToken"] = next_token
        expected = {"MaxResults": PAGE_SIZE}
        if token:
            expected["NextToken"] = token
        self.stub("ec2", region).add_response("describe_instances", answer, expected)

    def refuse(self, region, code, message="secret details about user me"):
        self.stub("ec2", region).add_client_error("describe_instances", code, message)


def ids_in(pages):
    rows, problems = map_instances(pages, SCANNED_AT)
    assert problems == []
    return [row["key"] for row in rows]


def test_every_region_and_every_page_is_read(tmp_path):
    aws = PretendAws()
    aws.start("us-east-1", "eu-west-1")
    aws.instances("eu-west-1", "i-0eu1")
    aws.instances("us-east-1", "i-0us1", next_token="more")
    aws.instances("us-east-1", "i-0us2", token="more")

    result = collect_ec2(aws.make_client, tmp_path)

    assert result.account_id == ACCOUNT
    assert ids_in(result.pages["us-east-1"]) == ["i-0us1", "i-0us2"]
    assert ids_in(result.pages["eu-west-1"]) == ["i-0eu1"]
    assert result.unread == []
    for stubber in aws.stubs.values():
        stubber.assert_no_pending_responses()


def test_each_answer_is_saved_as_it_was_read(tmp_path):
    aws = PretendAws()
    aws.start("us-east-1")
    aws.instances("us-east-1", "i-0us1")

    result = collect_ec2(aws.make_client, tmp_path)

    saved = json.loads((tmp_path / "raw/us-east-1/page-001.json").read_text(encoding="utf-8"))
    assert ids_in([saved]) == ids_in(result.pages["us-east-1"])
    assert saved["Reservations"][0]["Instances"][0]["LaunchTime"].startswith("2026-01-01")
    summary = json.loads((tmp_path / "raw/scan.json").read_text(encoding="utf-8"))
    assert summary == {"account_id": ACCOUNT, "regions": ["us-east-1"], "unread": []}


def test_secret_tag_values_are_never_kept(tmp_path):
    aws = PretendAws()
    aws.start("us-east-1")
    tags = [
        {"Key": "Name", "Value": "web-1"},
        {"Key": "app", "Value": "website"},
        {"Key": "db_password", "Value": "PLANTED"},
    ]
    aws.instances("us-east-1", "i-0us1", tags=tags)

    result = collect_ec2(aws.make_client, tmp_path)

    everything = json.dumps(result.pages, default=str)
    everything += "".join(p.read_text(encoding="utf-8") for p in tmp_path.rglob("*.json"))
    assert "PLANTED" not in everything
    assert "web-1" in everything and "db_password" in everything  # the label's name is kept
    row = map_instances(result.pages["us-east-1"], SCANNED_AT)[0][0]
    assert (row["name"], row["app"]) == ("web-1", "website")


@pytest.mark.parametrize("code", ["UnauthorizedOperation", "RequestLimitExceeded"])
def test_a_region_that_cannot_be_read_is_reported_and_the_rest_go_on(tmp_path, code):
    aws = PretendAws()
    aws.start("eu-west-1", "us-east-1")
    aws.refuse("eu-west-1", code)
    aws.instances("us-east-1", "i-0us1")

    result = collect_ec2(aws.make_client, tmp_path)

    assert result.unread == [{"region": "eu-west-1", "reason": code}]
    assert ids_in(result.pages["us-east-1"]) == ["i-0us1"]
    assert "secret details" not in (tmp_path / "raw/scan.json").read_text(encoding="utf-8")


def test_pages_read_before_a_failure_are_kept(tmp_path):
    aws = PretendAws()
    aws.start("us-east-1")
    aws.instances("us-east-1", "i-0us1", next_token="more")
    aws.refuse("us-east-1", "InternalError")

    result = collect_ec2(aws.make_client, tmp_path)

    assert ids_in(result.pages["us-east-1"]) == ["i-0us1"]
    assert result.unread == [{"region": "us-east-1", "reason": "InternalError"}]


def test_a_refused_start_stops_with_a_safe_message(tmp_path):
    aws = PretendAws()
    aws.sts.add_client_error("get_caller_identity", "ExpiredToken", "secret details")
    with pytest.raises(CollectError) as caught:
        collect_ec2(aws.make_client, tmp_path)
    assert str(caught.value) == "could not start the scan: ExpiredToken"


def test_not_being_signed_in_says_so(tmp_path):
    def make_client(service, region):
        raise NoCredentialsError()

    with pytest.raises(CollectError, match="not signed in"):
        collect_ec2(make_client, tmp_path)


def test_an_earlier_scan_is_never_overwritten(tmp_path):
    aws = PretendAws()
    aws.start("us-east-1")
    aws.instances("us-east-1", "i-0us1")
    collect_ec2(aws.make_client, tmp_path)
    before = (tmp_path / "raw/us-east-1/page-001.json").read_bytes()

    with pytest.raises(CollectError, match="already holds a scan"):
        collect_ec2(aws.make_client, tmp_path)

    assert (tmp_path / "raw/us-east-1/page-001.json").read_bytes() == before


def test_a_strange_region_name_cannot_become_a_folder(tmp_path):
    aws = PretendAws()
    aws.start("../../outside", "us-east-1")
    aws.instances("us-east-1")
    assert list(collect_ec2(aws.make_client, tmp_path).pages) == ["us-east-1"]


def test_real_clients_wait_and_retry_when_aws_is_busy():
    seen = {}

    class Session:
        def client(self, service, **options):
            seen.update(options, service=service)

    boto_clients(Session())("ec2", "us-east-1")
    assert seen["config"] is CLIENT_CONFIG
    assert seen["region_name"] == "us-east-1"
    assert CLIENT_CONFIG.retries == {"mode": "standard", "max_attempts": 5}
