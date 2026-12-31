"""Phase A step 5: checking an uploaded estate file, keeping it, and scanning it."""
import copy
import json
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text

from app.api_v1 import get_enqueuer
from app.database import engine
from app.estate import MAX_FILE_BYTES
from app.main import app
from app.scan_runner import MSG_UPLOAD_GONE, run_scan, sweep_old_uploads

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("db")]

SAMPLE = json.loads((Path(__file__).parent.parent / "sample" / "estate.json").read_text(encoding="utf-8"))
JSON_HEADERS = {"content-type": "application/json"}


@pytest.fixture(autouse=True)
def output_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("SCAN_OUTPUT_DIR", str(tmp_path / "scans"))
    return tmp_path / "scans"


@pytest.fixture
def queued_ids():
    ids: list[int] = []
    app.dependency_overrides[get_enqueuer] = lambda: ids.append
    yield ids
    app.dependency_overrides.pop(get_enqueuer, None)


def upload(client, data, raw: bytes | None = None, headers=JSON_HEADERS):
    body = raw if raw is not None else json.dumps(data).encode("utf-8")
    return client.post("/api/v1/estates/validate", content=body, headers=headers)


def upload_count() -> int:
    with engine.connect() as conn:
        return conn.execute(text("SELECT count(*) FROM estate_uploads")).scalar_one()


def small_estate() -> dict:
    """The first three resources of the sample, with only the dependencies between them."""
    data = copy.deepcopy(SAMPLE)
    data["resources"] = data["resources"][:3]
    keys = {r["key"] for r in data["resources"]}
    data["dependencies"] = [d for d in data.get("dependencies", []) if d["from"] in keys and d["to"] in keys]
    return data


# ---------- a good file ----------

def test_a_valid_file_is_checked_and_kept(client):
    r = upload(client, SAMPLE)
    assert r.status_code == 201
    body = r.json()
    uuid.UUID(body["upload_id"])
    assert body["resources"] == 15
    assert body["layers"][0] == "shared" and len(body["layers"]) == 3
    assert sum(body["types"].values()) == 15
    assert upload_count() == 1


def test_a_valid_file_can_be_scanned_end_to_end(client, queued_ids, output_dir):
    data = small_estate()
    upload_id = upload(client, data).json()["upload_id"]
    r = client.post("/api/v1/scans", json={"source": "upload", "upload_id": upload_id})
    assert r.status_code == 202
    sid = r.json()["id"]
    assert queued_ids == [sid]
    with engine.connect() as conn:
        row = conn.execute(text("SELECT source_kind, upload_id, account_id, region FROM scans")).one()
    assert row.source_kind == "upload" and str(row.upload_id) == upload_id
    assert row.account_id == data["scan"]["account_id"]

    assert run_scan(sid) == "succeeded"
    body = client.get(f"/api/v1/scans/{sid}").json()
    assert body["status"] == "succeeded" and body["source_kind"] == "upload"
    assert body["counts"]["resources"] == 3  # the uploaded file, not the sample
    out = output_dir / str(sid)
    assert (out / "terraform" / "GAPS.txt").is_file() and (out / "estate.json").is_file()


# ---------- a bad file ----------

def bad(mutate):
    data = copy.deepcopy(SAMPLE)
    mutate(data)
    return data


def dup_key(d):
    d["resources"][1]["key"] = d["resources"][0]["key"]


def cycle(d):
    d["resources"][0]["app"], d["resources"][1]["app"] = "aaa", "bbb"
    keys = (d["resources"][0]["key"], d["resources"][1]["key"])
    d["dependencies"] = [
        {"from": keys[0], "to": keys[1], "relationship": "uses"},
        {"from": keys[1], "to": keys[0], "relationship": "uses"},
    ]


@pytest.mark.parametrize(
    "mutate, field",
    [
        (lambda d: d["scan"].update(account_id="12345"), "scan.account_id"),
        (lambda d: d["scan"].update(region="mars"), "scan.region"),
        (lambda d: d.update(resources=[]), "resources"),
        (lambda d: d["resources"][2].update(key="Bad Key!"), "resources[2].key"),
        (lambda d: d["resources"][0].update(resource_type="Not-Valid"), "resources[0].resource_type"),
        (lambda d: d["resources"][0].update(config="nope"), "resources[0].config"),
        (dup_key, "resources[1].key"),
        (lambda d: d["dependencies"].append({"from": "x", "to": "y", "relationship": "r"}), "dependencies[%d]"),
    ],
)
def test_errors_name_the_field(client, mutate, field):
    data = bad(mutate)
    r = upload(client, data)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "invalid_estate"
    path = next(iter(err["fields"]))
    if "%d" in field:
        field = field % (len(data["dependencies"]) - 1)
    assert path == field
    assert not err["fields"][path].startswith(path)  # the path is the key, the text is the problem
    assert upload_count() == 0  # nothing is kept


def test_a_layer_loop_is_refused_now_not_in_the_worker(client):
    r = upload(client, bad(cycle))
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_estate"
    assert upload_count() == 0


@pytest.mark.parametrize(
    "raw, fragment",
    [
        (b"{not json", "not valid JSON"),
        (b"\xff\xfe\x00bad", "UTF-8"),
        (b"[1, 2, 3]", "JSON object"),
        (b'{"resources": []}', "must be an object"),
        (b"[" * 200_000, "nested too deeply"),
    ],
)
def test_a_file_that_is_not_an_estate(client, raw, fragment):
    r = upload(client, None, raw=raw)
    assert r.status_code == 422
    message = " ".join(r.json()["error"]["fields"].values())
    assert fragment in message
    assert upload_count() == 0


def test_hostile_text_is_not_echoed_and_the_reply_is_json(client):
    data = bad(lambda d: d["resources"][0].update(key="<script>alert(1)</script>"))
    r = upload(client, data)
    assert r.status_code == 422
    assert r.headers["content-type"].startswith("application/json")
    assert "<script>" not in r.text  # the bad key is described, not repeated


def test_wrong_content_type_is_refused(client):
    r = client.post("/api/v1/estates/validate", content=json.dumps(SAMPLE), headers={"content-type": "text/plain"})
    assert r.status_code == 415 and r.json()["error"]["code"] == "unsupported_media_type"
    r = client.post("/api/v1/estates/validate", data={"file": json.dumps(SAMPLE)})  # a form post
    assert r.status_code == 415
    assert upload_count() == 0


def test_too_large_is_refused_with_or_without_a_declared_length(client):
    huge = b'{"x": "' + b"a" * MAX_FILE_BYTES + b'"}'
    r = upload(client, None, raw=huge)  # length is declared
    assert r.status_code == 413 and r.json()["error"]["code"] == "file_too_large"

    def chunks():  # no content-length: sent in pieces
        for _ in range(MAX_FILE_BYTES // 100_000 + 2):
            yield b"a" * 100_000

    r = client.post("/api/v1/estates/validate", content=chunks(), headers=JSON_HEADERS)
    assert r.status_code == 413
    assert upload_count() == 0


def test_too_many_waiting_uploads_gives_429(client, monkeypatch):
    from app import api_v1

    monkeypatch.setattr(api_v1, "MAX_STORED_UPLOADS", 1)
    assert upload(client, SAMPLE).status_code == 201
    r = upload(client, SAMPLE)
    assert r.status_code == 429 and r.json()["error"]["code"] == "too_many_uploads"


# ---------- using an upload ----------

def test_an_unknown_upload_id_is_refused(client, queued_ids):
    r = client.post("/api/v1/scans", json={"source": "upload", "upload_id": str(uuid.uuid4())})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "upload_not_found" and "upload_id" in err["fields"]
    assert queued_ids == []


def test_an_upload_can_be_scanned_again_later(client, queued_ids, output_dir):
    upload_id = upload(client, small_estate()).json()["upload_id"]
    first = client.post("/api/v1/scans", json={"source": "upload", "upload_id": upload_id}).json()["id"]
    assert run_scan(first) == "succeeded"
    second = client.post("/api/v1/scans", json={"source": "upload", "upload_id": upload_id})
    assert second.status_code == 202


def test_a_deleted_upload_fails_the_scan_safely(client, queued_ids, output_dir):
    upload_id = upload(client, small_estate()).json()["upload_id"]
    sid = client.post("/api/v1/scans", json={"source": "upload", "upload_id": upload_id}).json()["id"]
    with engine.begin() as conn:
        conn.execute(text("UPDATE scans SET upload_id = NULL WHERE id = :id"), {"id": sid})
        conn.execute(text("DELETE FROM estate_uploads"))
    assert run_scan(sid) == "failed"
    with engine.connect() as conn:
        assert conn.execute(text("SELECT error_message FROM scans WHERE id = :id"), {"id": sid}).scalar() == MSG_UPLOAD_GONE


def test_old_unused_uploads_are_deleted_but_used_and_fresh_ones_stay(client, queued_ids):
    old_unused = upload(client, SAMPLE).json()["upload_id"]
    old_used = upload(client, SAMPLE).json()["upload_id"]
    fresh = upload(client, SAMPLE).json()["upload_id"]
    client.post("/api/v1/scans", json={"source": "upload", "upload_id": old_used})
    with engine.begin() as conn:
        for uid in (old_unused, old_used):
            conn.execute(
                text("UPDATE estate_uploads SET created_at = now() - interval '3 days' WHERE id = :id"), {"id": uid}
            )
    assert sweep_old_uploads() == 1
    with engine.connect() as conn:
        left = {str(r[0]) for r in conn.execute(text("SELECT id FROM estate_uploads"))}
    assert left == {old_used, fresh}


# ---------- files that used to crash or fail later ----------

def loop_inside_one_app(d):
    first, second = d["resources"][0], d["resources"][1]
    second["app"] = first.get("app", "shared")
    d["dependencies"] = [
        {"from": first["key"], "to": second["key"], "relationship": "uses"},
        {"from": second["key"], "to": first["key"], "relationship": "uses"},
    ]


@pytest.mark.parametrize(
    "mutate",
    [
        loop_inside_one_app,
        lambda d: d.update(dependencies=5),
        lambda d: d["resources"][0].update(config={"inbound": ["22"]}),
        lambda d: d["resources"][0].update(config={"size_gb": float("inf")}),
        lambda d: d["resources"][0].update(name="a\x00b"),
    ],
)
def test_a_bad_shape_is_a_422_not_a_crash(client, mutate):
    r = upload(client, bad(mutate))
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "invalid_estate"
    assert upload_count() == 0


def test_a_file_that_grows_when_the_worker_rewrites_it_still_scans(client, queued_ids):
    data = small_estate()
    data["resources"][0]["config"]["note"] = "é" * 200_000  # 400 KB sent, 1.2 MB once escaped
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    assert len(raw) < MAX_FILE_BYTES < len(json.dumps(data))
    upload_id = upload(client, None, raw=raw).json()["upload_id"]
    sid = client.post("/api/v1/scans", json={"source": "upload", "upload_id": upload_id}).json()["id"]
    assert run_scan(sid) == "succeeded"


# ---------- the limit on waiting uploads ----------

def test_uploads_that_were_scanned_do_not_count_toward_the_limit(client, queued_ids, monkeypatch):
    monkeypatch.setattr("app.api_v1.MAX_STORED_UPLOADS", 1)
    upload_id = upload(client, small_estate()).json()["upload_id"]
    assert client.post("/api/v1/scans", json={"source": "upload", "upload_id": upload_id}).status_code == 202
    assert upload(client, small_estate()).status_code == 201


def test_expired_uploads_do_not_count_toward_the_limit(client, monkeypatch):
    monkeypatch.setattr("app.api_v1.MAX_STORED_UPLOADS", 1)
    assert upload(client, small_estate()).status_code == 201
    with engine.begin() as conn:
        conn.execute(text("UPDATE estate_uploads SET created_at = now() - interval '2 days'"))
    assert upload(client, small_estate()).status_code == 201
