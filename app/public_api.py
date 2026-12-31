"""Public routes under /api/v1 that need no scan: request access. Nothing here reads a cloud account."""
import re
import threading
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text

from app.api_v1 import ApiError
from app.database import engine

router = APIRouter(prefix="/api/v1")


# ---------- request access ----------

MAX_STORED_REQUESTS = 1000
RATE_LIMIT = 5  # requests ...
RATE_WINDOW_SECONDS = 3600  # ... per address per hour, counted in this process only
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")  # keeps tab, newline and carriage return

_hits: dict[str, deque] = defaultdict(deque)
_hits_lock = threading.Lock()
_now = time.monotonic  # replaced in tests


def _too_many(client: str) -> bool:
    now = _now()
    with _hits_lock:
        window = _hits[client]
        while window and now - window[0] > RATE_WINDOW_SECONDS:
            window.popleft()
        if len(window) >= RATE_LIMIT:
            return True
        window.append(now)
        if len(_hits) > 10_000:  # never let the table grow without bound
            for key in [k for k, v in _hits.items() if not v or now - v[-1] > RATE_WINDOW_SECONDS]:
                del _hits[key]
        return False


class AccessRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=254)
    company: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=80)
    message: str = Field(default="", max_length=2000)
    website: str = Field(default="", max_length=200)  # a trap field: people leave it empty, scripts fill it

    @field_validator("name", "company", "role", "message", "website")
    @classmethod
    def no_control_characters(cls, v: str) -> str:
        if CONTROL.search(v):
            raise ValueError("must be plain text")
        return v

    @field_validator("email")
    @classmethod
    def looks_like_an_email(cls, v: str) -> str:
        if not EMAIL.match(v) or CONTROL.search(v):
            raise ValueError("must be an email address")
        return v


@router.post("/access-requests", status_code=201)
def request_access(body: AccessRequest, request: Request):
    client = request.client.host if request.client else "unknown"
    if _too_many(client):
        raise ApiError(429, "rate_limited", "Too many requests from this address. Try again later.")
    if body.website:
        return {"received": True}  # a script filled the trap field: say yes, store nothing
    with engine.begin() as conn:
        stored = conn.execute(text("SELECT count(*) FROM access_requests")).scalar_one()
        if stored >= MAX_STORED_REQUESTS:
            raise ApiError(429, "too_many_requests", "We are not taking more requests right now.")
        conn.execute(
            text(
                "INSERT INTO access_requests (name, email, company, role, message) "
                "VALUES (:name, :email, :company, :role, :message)"
            ),
            body.model_dump(exclude={"website"}),
        )
    return {"received": True}
