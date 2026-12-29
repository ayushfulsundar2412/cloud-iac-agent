"""The queue (Redis + RQ). The API puts a scan id on it; `python -m app.worker` takes it off."""
import os

import redis
from rq import Queue, Retry

QUEUE_NAME = "scans"


class QueueUnavailable(Exception):
    """Redis is not configured or cannot be reached."""


def get_redis() -> redis.Redis:
    url = os.environ.get("REDIS_URL", "")
    if not url:
        raise QueueUnavailable("REDIS_URL is not set")
    return redis.Redis.from_url(url, socket_connect_timeout=2, socket_timeout=5)


def enqueue_scan(scan_id: int) -> None:
    """Queue one scan. Retries at most once, and only when the worker raises (infrastructure errors).

    The retry has no delay on purpose: a delayed retry is only run by an RQ scheduler, which our worker
    does not start, so the job would wait for ever."""
    from app.scan_runner import JOB_TIMEOUT_SECONDS, run_scan  # imported here: the API need not load the worker code

    try:
        queue = Queue(QUEUE_NAME, connection=get_redis())
        queue.enqueue(
            run_scan,
            int(scan_id),
            job_timeout=JOB_TIMEOUT_SECONDS,
            retry=Retry(max=1),
            result_ttl=60,
            failure_ttl=86400,
        )
    except redis.RedisError as exc:
        raise QueueUnavailable(str(exc)) from exc
