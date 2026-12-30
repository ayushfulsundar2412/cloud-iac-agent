"""Turn saved EC2 DescribeInstances answers into estate rows.

Pure functions: no AWS calls, no files, no clock. Only the fields named here are copied,
so anything else in an answer (user data, keys, other tags, addresses) is left behind.

Field names follow the AWS CLI reference for describe-instances (read 2026-12-29):
https://docs.aws.amazon.com/cli/latest/reference/ec2/describe-instances.html
"""
import re
from datetime import datetime, timezone

from app.estate import KEY_PATTERN, UNSTORABLE

STATES = {"pending", "running", "shutting-down", "terminated", "stopping", "stopped"}
GONE = {"shutting-down", "terminated"}  # deleted servers: nothing to report or adopt

# AWS does not document the wording of StateTransitionReason (checked 2026-12-29). Security
# Hub control EC2.4 says it carries a timestamp. This is the shape we expect, such as
# "User initiated (2026-01-31 10:15:00 GMT)", to be confirmed on the sandbox. Anything else
# means "unknown", never a guess.
STOPPED_AT = re.compile(r"\((\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) GMT\)")


def _dict(value) -> dict:
    return value if isinstance(value, dict) else {}


def _list(value) -> list:
    return value if isinstance(value, list) else []


def _text(value) -> str:
    """The value as storable text, or "" if it is not text."""
    return UNSTORABLE.sub("", value) if isinstance(value, str) else ""


def _tags(instance: dict) -> dict:
    tags = (_dict(tag) for tag in _list(instance.get("Tags")))
    return {_text(tag.get("Key")): _text(tag.get("Value")) for tag in tags}


def _layer(value: str) -> str:
    """The app tag as a folder name: 'Billing API' becomes 'billing-api'."""
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:50].strip("-") or "shared"


def _public_ip(instance: dict, state: str):
    """True, False, or None for unknown. The address itself is never stored."""
    links = [instance.get("PublicIpAddress")]
    for interface in _list(instance.get("NetworkInterfaces")):
        links.append(_dict(_dict(interface).get("Association")).get("PublicIp"))
    if any(_text(link) for link in links):
        return True
    # No address on a running server means it has none (Security Hub EC2.9 judges it the same
    # way). A stopped server gives its address back and gets a new one when started, so for
    # it we cannot tell:
    # https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-instance-addressing.html
    return False if state == "running" else None


def _stopped_days(instance: dict, scanned_at: datetime):
    """Whole days since the server was stopped, or None if AWS did not say when."""
    match = STOPPED_AT.search(_text(instance.get("StateTransitionReason")))
    if not match:
        return None
    try:
        stopped_at = datetime.strptime(match.group(1), "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None
    age = scanned_at - stopped_at.replace(tzinfo=timezone.utc)
    return age.days if age.days >= 0 else None


def _managed_by(instance: dict, tags: dict):
    """Set when AWS creates and removes the server itself, so it should not be adopted alone.
    Auto Scaling tags its instances:
    https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-tagging.html"""
    if "aws:autoscaling:groupName" in tags:
        return "auto scaling"
    return "spot" if instance.get("InstanceLifecycle") == "spot" else None


def _network(instance: dict) -> dict:
    """Where the server sits and what it may do. Ids and names only."""
    groups = (_text(_dict(g).get("GroupId")) for g in _list(instance.get("SecurityGroups")))
    # arn:aws:iam::<account>:instance-profile/<path/>name - only the name is kept
    profile = _text(_dict(instance.get("IamInstanceProfile")).get("Arn"))
    check = instance.get("SourceDestCheck")
    return {
        "security_group_ids": [g for g in groups if g] or None,
        "subnet_id": _text(instance.get("SubnetId")) or None,
        "iam_instance_profile": profile.rsplit("/", 1)[-1] if "/" in profile else None,
        "source_dest_check": check if isinstance(check, bool) else None,
    }


def _config(instance: dict, tags: dict, state: str, scanned_at: datetime) -> dict:
    """The settings we keep. A setting we could not read is left out, which means unknown."""
    options = _dict(instance.get("MetadataOptions"))
    tokens, endpoint = options.get("HttpTokens"), options.get("HttpEndpoint")
    config = {
        "ami": _text(instance.get("ImageId")) or None,
        "instance_type": _text(instance.get("InstanceType")) or None,
        "state": state or None,
        "metadata_http_tokens": tokens if tokens in ("optional", "required") else None,
        "metadata_http_endpoint": endpoint if endpoint in ("enabled", "disabled") else None,
        "public_ip": _public_ip(instance, state),
        "stopped_days": _stopped_days(instance, scanned_at) if state == "stopped" else None,
        "managed_by": _managed_by(instance, tags),
        **_network(instance),
    }
    return {name: value for name, value in config.items() if value is not None}


def map_instances(pages: list, scanned_at: datetime) -> tuple:
    """(rows, problems) from a list of DescribeInstances answers, one per page.

    rows are resources in the estate file format. problems are fixed messages about
    entries that could not be read; they never repeat text from the answer.
    scanned_at must carry a time zone.
    """
    rows, problems, seen = [], [], set()
    for page_number, page in enumerate(pages, start=1):
        reservations = _dict(page).get("Reservations")
        if not isinstance(reservations, list):
            problems.append(f"page {page_number}: no list of reservations")
            continue
        instances = [i for r in reservations for i in _list(_dict(r).get("Instances"))]
        for position, instance in enumerate(instances, start=1):
            instance = _dict(instance)
            instance_id = _text(instance.get("InstanceId"))
            if not KEY_PATTERN.match(instance_id):
                problems.append(f"page {page_number}, instance {position}: no usable instance id")
                continue
            name_of_state = _dict(instance.get("State")).get("Name")
            state = name_of_state if name_of_state in STATES else ""
            if state in GONE or instance_id in seen:
                continue
            seen.add(instance_id)
            tags = _tags(instance)
            rows.append(
                {
                    "key": instance_id,
                    "resource_type": "ec2_instance",
                    "resource_id": instance_id,
                    "name": tags.get("Name") or None,
                    "app": _layer(tags.get("app", "")),
                    "config": _config(instance, tags, state, scanned_at),
                }
            )
    return rows, problems
