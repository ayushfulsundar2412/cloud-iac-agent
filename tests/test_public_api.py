"""Public routes: rule catalogue, sample report, request access. Needs Postgres like every test."""
import pytest
from sqlalchemy import text

from app import public_api
from app.database import engine
from app.findings.engine import RULES
from app.reporting.knowledge import KNOWLEDGE

pytestmark = [pytest.mark.database, pytest.mark.usefixtures("db")]


@pytest.fixture(autouse=True)
def fresh_limiter():
    public_api._hits.clear()
    yield
    public_api._hits.clear()


GOOD = {"name": "Ada Lovelace", "email": "ada@example.com", "company": "Analytical Ltd", "role": "Platform lead", "message": "Hi"}


def stored() -> list:
    with engine.connect() as conn:
        return list(conn.execute(text("SELECT name, email, company, role, message FROM access_requests")).mappings())


# ---------- rules ----------

def test_rules_lists_every_registered_rule_with_words(client):
    items = client.get("/api/v1/rules").json()["items"]
    assert {i["rule_id"] for i in items} == set(RULES) and len(items) == 14
    for i in items:
        assert i["why"] and i["fix"] and i["title"] and i["applies_to"]
        assert i["why"] == KNOWLEDGE[i["rule_id"]]["why"]
    assert [i["severity"] for i in items] == sorted((i["severity"] for i in items), key=["high", "medium", "low"].index)


# ---------- sample report ----------

def test_sample_report_is_the_pinned_demo_and_needs_no_scan(client):
    r = client.get("/api/v1/sample-report")
    assert r.status_code == 200
    body = r.json()
    assert body["summary"]["resources_checked"] == 15 and body["summary"]["findings"] == 13
    assert body["summary"]["by_severity"] == {"high": 4, "medium": 5, "low": 4}
    assert body["summary"]["savings"]["total_usd"] == 43.65
    assert len(body["terraform"]["gaps"]) == 7
    with engine.connect() as conn:  # nothing was written to the scan tables
        assert conn.execute(text("SELECT count(*) FROM scans")).scalar_one() == 0


def test_sample_report_is_built_once(client, monkeypatch):
    public_api.build_sample_report()  # make sure it is cached
    monkeypatch.setattr(public_api, "run_pipeline", lambda *a, **k: pytest.fail("pipeline ran again"))
    assert client.get("/api/v1/sample-report").status_code == 200


def test_a_failing_sample_gives_a_safe_503(client, monkeypatch):
    monkeypatch.setattr(public_api, "_sample_cache", None)

    def boom(*a, **k):
        raise RuntimeError("secret internal detail")

    monkeypatch.setattr(public_api, "run_pipeline", boom)
    r = client.get("/api/v1/sample-report")
    assert r.status_code == 503 and r.json()["error"]["code"] == "sample_unavailable"
    assert "secret" not in r.text


# ---------- request access ----------

def test_a_request_is_stored(client):
    r = client.post("/api/v1/access-requests", json=GOOD)
    assert r.status_code == 201 and r.json() == {"received": True}
    assert stored() == [{k: v for k, v in GOOD.items()}]


def test_message_is_optional_and_text_is_trimmed(client):
    r = client.post("/api/v1/access-requests", json={**GOOD, "name": "  Ada  ", "message": ""})
    assert r.status_code == 201
    assert stored()[0]["name"] == "Ada" and stored()[0]["message"] == ""


@pytest.mark.parametrize(
    "change",
    [
        {"name": ""},
        {"name": "x" * 101},
        {"email": "not-an-email"},
        {"email": "a b@example.com"},
        {"email": "a@b"},
        {"email": "a@example.com\nBcc: x@y.com"},
        {"company": ""},
        {"role": "x" * 81},
        {"message": "x" * 2001},
        {"name": "bad\x00name"},
        {"message": "bell\x07"},
        {"aws_access_key": "AKIA..."},  # no cloud fields exist, extra fields are refused
    ],
)
def test_bad_requests_are_refused_and_not_stored(client, change):
    r = client.post("/api/v1/access-requests", json={**GOOD, **change})
    assert r.status_code == 422 and r.json()["error"]["code"] == "validation_error"
    assert stored() == []


def test_an_error_does_not_echo_what_was_sent(client):
    r = client.post("/api/v1/access-requests", json={**GOOD, "email": "secret-looking@@x"})
    assert "secret-looking" not in r.text


def test_missing_fields_are_refused(client):
    r = client.post("/api/v1/access-requests", json={"name": "Ada"})
    assert r.status_code == 422
    assert {"email", "company", "role"} <= set(r.json()["error"]["fields"])


def test_hostile_text_is_stored_as_inert_text(client):
    hostile = "<script>alert(1)</script>'; DROP TABLE scans; --"
    assert client.post("/api/v1/access-requests", json={**GOOD, "company": hostile}).status_code == 201
    assert stored()[0]["company"] == hostile
    with engine.connect() as conn:
        assert conn.execute(text("SELECT to_regclass('scans')")).scalar() is not None


def test_the_trap_field_stores_nothing_but_looks_like_success(client):
    r = client.post("/api/v1/access-requests", json={**GOOD, "website": "http://spam.example"})
    assert r.status_code == 201 and r.json() == {"received": True}
    assert stored() == []


def test_rate_limit_is_per_address_and_resets(client, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(public_api, "_now", lambda: clock[0])
    for _ in range(public_api.RATE_LIMIT):
        assert client.post("/api/v1/access-requests", json=GOOD).status_code == 201
    blocked = client.post("/api/v1/access-requests", json=GOOD)
    assert blocked.status_code == 429 and blocked.json()["error"]["code"] == "rate_limited"
    clock[0] += public_api.RATE_WINDOW_SECONDS + 1
    assert client.post("/api/v1/access-requests", json=GOOD).status_code == 201


def test_storage_is_capped(client, monkeypatch):
    monkeypatch.setattr(public_api, "MAX_STORED_REQUESTS", 1)
    assert client.post("/api/v1/access-requests", json=GOOD).status_code == 201
    r = client.post("/api/v1/access-requests", json=GOOD)
    assert r.status_code == 429 and r.json()["error"]["code"] == "too_many_requests"
    assert len(stored()) == 1
