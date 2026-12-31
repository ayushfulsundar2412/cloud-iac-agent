from app.generation.hcl import hcl_str

WORLD = {"0.0.0.0/0", "::/0"}  # the whole internet, IPv4 and IPv6
ADMIN_PORTS = (22, 3389)  # SSH and remote desktop


def is_world_admin_rule(perm) -> bool:
    """True for an inbound rule that opens SSH or remote desktop to the whole internet.
    Ports that cannot be read are not guessed at: the answer is False."""
    if not isinstance(perm, dict) or str(perm.get("cidr")) not in WORLD:
        return False
    if str(perm.get("protocol", "tcp")) != "tcp":
        return False
    try:
        low = int(perm.get("from_port", perm.get("port")))
        high = int(perm.get("to_port", perm.get("port")))
    except (TypeError, ValueError):
        return False
    return any(low <= port <= high for port in ADMIN_PORTS)


def _import_block(tf_type: str, local: str, import_id: str) -> str:
    return f"import {{\n  to = {tf_type}.{local}\n  id = {hcl_str(import_id)}\n}}"


def needs_admin_cidr(resource: dict) -> bool:
    """True if a security group has a rule the 'fix' mode would restrict."""
    if resource.get("resource_type") != "security_group":
        return False
    config = resource.get("config")
    inbound = config.get("inbound", []) if isinstance(config, dict) else []
    if not isinstance(inbound, list):
        return False
    return any(is_world_admin_rule(rule) for rule in inbound)


def _s3_bucket(r: dict, local: str, refs: dict, fix: bool = False):
    bucket = r.get("resource_id")
    if not bucket:
        return [], [f"resource {r['id']}: s3 bucket has no name"]
    cfg = r.get("config") or {}
    blocks = [
        f'resource "aws_s3_bucket" "{local}" {{\n  bucket = {hcl_str(bucket)}\n}}',
        _import_block("aws_s3_bucket", local, bucket),
    ]
    if cfg.get("versioning") is True:
        blocks += [
            f'resource "aws_s3_bucket_versioning" "{local}" {{\n'
            f"  bucket = aws_s3_bucket.{local}.id\n"
            "  versioning_configuration {\n"
            '    status = "Enabled"\n'
            "  }\n"
            "}",
            _import_block("aws_s3_bucket_versioning", local, bucket),
        ]
    if fix and cfg.get("public_access_block") is False:
        blocks.append(
            f'resource "aws_s3_bucket_public_access_block" "{local}" {{\n'
            "  # Proposed fix: block all public access to this bucket\n"
            f"  bucket                  = aws_s3_bucket.{local}.id\n"
            "  block_public_acls       = true\n"
            "  block_public_policy     = true\n"
            "  ignore_public_acls      = true\n"
            "  restrict_public_buckets = true\n"
            "}"
        )
    return blocks, []


def _security_group(r: dict, local: str, refs: dict, fix: bool = False):
    name = r.get("name")
    if not name:
        return [], [f"resource {r['id']}: security group has no name"]
    cfg = r.get("config") or {}
    gaps = []
    lines = [f'resource "aws_security_group" "{local}" {{', f"  name = {hcl_str(name)}"]
    if cfg.get("description"):
        lines.append(f"  description = {hcl_str(cfg['description'])}")
    for rule in cfg.get("inbound", []):
        try:
            port = rule.get("port")
            from_port = int(rule.get("from_port", port))
            to_port = int(rule.get("to_port", port))
            cidr = str(rule["cidr"])
            if not (0 <= from_port <= 65535 and 0 <= to_port <= 65535):
                raise ValueError("port out of range")
        except (KeyError, TypeError, ValueError):
            gaps.append(f"resource {r['id']}: skipped an inbound rule that could not be read")
            continue
        restrict = fix and is_world_admin_rule(rule)
        lines += ["", "  ingress {"]
        if restrict:
            lines.append("    # Proposed fix: this rule was open to the whole internet")
        lines += [
            f"    from_port   = {from_port}",
            f"    to_port     = {to_port}",
            f"    protocol    = {hcl_str(rule.get('protocol', 'tcp'))}",
            "    cidr_blocks = [var.admin_cidr]" if restrict else f"    cidr_blocks = [{hcl_str(cidr)}]",
            "  }",
        ]
    lines.append("}")
    blocks = ["\n".join(lines), _import_block("aws_security_group", local, r["resource_id"])]
    return blocks, gaps


def _is_text(value) -> bool:
    return isinstance(value, str) and value != ""


def _ec2_instance(r: dict, local: str, refs: dict, fix: bool = False):
    cfg = r.get("config") or {}
    ami, instance_type = cfg.get("ami"), cfg.get("instance_type")
    missing = [k for k, v in (("ami", ami), ("instance_type", instance_type)) if not v]
    if missing:
        return [], [f"resource {r['id']}: instance skipped, missing {', '.join(missing)}"]
    if cfg.get("managed_by") in ("auto scaling", "spot"):
        return [], [
            f"resource {r['id']}: instance skipped, it is managed by {cfg['managed_by']}, "
            "so AWS may replace it at any time"
        ]
    lines = [
        f'resource "aws_instance" "{local}" {{',
        f"  ami           = {hcl_str(ami)}",
        f"  instance_type = {hcl_str(instance_type)}",
    ]
    if _is_text(cfg.get("subnet_id")):
        lines.append(f"  subnet_id     = {hcl_str(cfg['subnet_id'])}")
    # A group we also generate is referred to by name, any other by its AWS id
    references = refs.get("security_groups") or {}
    listed = cfg.get("security_group_ids")
    listed = [g for g in listed if _is_text(g)] if isinstance(listed, list) else []
    groups = [references.get(g) or hcl_str(g) for g in listed] or list(references.values())
    if groups:
        lines.append(f"  vpc_security_group_ids = [{', '.join(groups)}]")
    if _is_text(cfg.get("iam_instance_profile")):
        lines.append(f"  iam_instance_profile = {hcl_str(cfg['iam_instance_profile'])}")
    if cfg.get("source_dest_check") is False:  # left out, Terraform would switch it back on
        lines.append("  source_dest_check = false")
    # only when the older metadata service is known to be allowed; unknown is left alone
    imds_off = cfg.get("metadata_http_endpoint") == "disabled"
    if fix and not imds_off and cfg.get("metadata_http_tokens") == "optional":
        lines += [
            "",
            "  # Proposed fix: require the newer metadata service (IMDSv2)",
            "  metadata_options {",
            '    http_tokens = "required"',
            "  }",
        ]
    if r.get("name"):
        lines += ["", "  tags = {", f"    Name = {hcl_str(r['name'])}", "  }"]
    lines += [
        "",
        "  # We do not copy your other tags (they can hold secrets), so Terraform must leave tags alone",
        "  lifecycle {",
        "    ignore_changes = [tags]",
        "  }",
        "}",
    ]
    blocks = ["\n".join(lines), _import_block("aws_instance", local, r["resource_id"])]
    return blocks, []


# resource_type in our database -> the function that writes its Terraform
RENDERERS = {
    "s3_bucket": _s3_bucket,
    "security_group": _security_group,
    "ec2_instance": _ec2_instance,
}