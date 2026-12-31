from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class ScanCreate(BaseModel):
    """What the client sends to start a scan."""
    account_id: str = Field(pattern=r"^\d{12}$")  # AWS account IDs are 12 digits or else rejected
    region: str


class ScanOut(BaseModel):
    """What we send back."""
    id: int
    account_id: str
    region: str
    status: str
    started_at: datetime | None = None  # empty while a scan is still queued


class ResourceCreate(BaseModel):
    resource_type: str
    resource_id: str
    name: str | None = None
    app: str = Field(default="shared", min_length=1, max_length=50, pattern=r"^[a-z0-9-]+$")
    config: dict[str, Any] = Field(default_factory=dict)


class ResourceOut(ResourceCreate):
    id: int
    scan_id: int
    created_at: datetime

class DependencyCreate(BaseModel):
    from_resource_id: int
    to_resource_id: int
    relationship: str = Field(min_length=1)


class DependencyOut(DependencyCreate):
    id: int
    scan_id: int
