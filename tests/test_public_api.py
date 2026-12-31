"""Public routes: request access. Needs Postgres."""
import pytest
from sqlalchemy import text

from app import public_api
from app.database import engine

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
