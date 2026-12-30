"""Ask AWS for its EC2 instances, region by region, and keep the answers.

Read-only: the only calls are GetCallerIdentity, DescribeRegions and DescribeInstances.
User data is never asked for. Tag values, which can hold secrets, are removed before an
answer is kept, except the few the mapper reads.

make_client(service, region) returns a boto3 client. Passing it in lets tests use a
pretend AWS.
"""
import json
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError

from app.estate import REGION_PATTERN

# boto3 itself waits and tries again when AWS says "slow down" (throttling)
CLIENT_CONFIG = Config(
    retries={"mode": "standard", "max_attempts": 5}, connect_timeout=10, read_timeout=60
)
PAGE_SIZE = 100
KEPT_TAGS = {"Name", "app", "aws:autoscaling:groupName"}
REMOVED = "(removed)"


class CollectError(Exception):
    """Nothing could be collected. The message is safe to show."""


@dataclass
class Collection:
    account_id: str
    pages: dict = field(default_factory=dict)  # region -> DescribeInstances answers
    unread: list = field(default_factory=list)  # {"region", "reason"}


def boto_clients(session):
    """make_client for a real boto3 session."""

    def make_client(service: str, region: str):
        return session.client(service, region_name=region, config=CLIENT_CONFIG)

    return make_client


def _reason(error: Exception) -> str:
    """AWS's short error code, or the kind of error. Never the message: it can name
    accounts, users and addresses."""
    if isinstance(error, ClientError):
        code = str(error.response.get("Error", {}).get("Code", ""))
        if code.replace(".", "").isalnum():
            return code
    return type(error).__name__


def _without_tag_values(value):
    """A copy of an answer with every tag value removed, except the ones we read."""
    if isinstance(value, list):
        return [_without_tag_values(item) for item in value]
    if not isinstance(value, dict):
        return value
    copy = {}
    for name, item in value.items():
        if name in ("Tags", "TagSet") and isinstance(item, list):
            copy[name] = [
                tag if tag.get("Key") in KEPT_TAGS else {"Key": tag.get("Key"), "Value": REMOVED}
                for tag in item
            ]
        else:
            copy[name] = _without_tag_values(item)
    return copy


def _as_text(value):
    """JSON cannot hold dates, so write them as text."""
    if isinstance(value, datetime):
        return value.isoformat()
    raise TypeError(f"cannot save a {type(value).__name__}")


def _save(path: Path, data) -> None:
    """Write a new file. "x" refuses to overwrite, so a kept answer is never changed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, default=_as_text)


def _first_questions(make_client, home_region: str):
    """(account id, regions to read)."""
    try:
        account = make_client("sts", home_region).get_caller_identity()["Account"]
        # by default this lists only the regions that are switched on for the account
        answer = make_client("ec2", home_region).describe_regions()
    except NoCredentialsError:
        raise CollectError("you are not signed in to AWS") from None
    except (BotoCoreError, ClientError) as error:
        raise CollectError(f"could not start the scan: {_reason(error)}") from None
    names = (str(item.get("RegionName", "")) for item in answer.get("Regions", []))
    # region names become folder names, so anything else is ignored
    return account, sorted(name for name in names if REGION_PATTERN.match(name))


def collect_ec2(make_client, out_dir, home_region: str = "us-east-1") -> Collection:
    """Read every switched-on region and save the answers under out_dir/raw.

    A region that cannot be read is listed in `unread` and the others are still read.
    Pages read before a failure are kept. out_dir must not hold an earlier scan.
    """
    raw = Path(out_dir) / "raw"
    if raw.exists():
        raise CollectError("this folder already holds a scan, use a new one")
    account, regions = _first_questions(make_client, home_region)
    result = Collection(account_id=account)

    for region in regions:
        pages = result.pages[region] = []
        try:
            paginator = make_client("ec2", region).get_paginator("describe_instances")
            for number, page in enumerate(
                paginator.paginate(PaginationConfig={"PageSize": PAGE_SIZE}), start=1
            ):
                page = _without_tag_values(
                    {name: value for name, value in page.items() if name != "ResponseMetadata"}
                )
                _save(raw / region / f"page-{number:03}.json", page)
                pages.append(page)
        except (BotoCoreError, ClientError) as error:
            result.unread.append({"region": region, "reason": _reason(error)})

    _save(raw / "scan.json", {"account_id": account, "regions": regions, "unread": result.unread})
    return result
