"""The background worker. Start it with:  python -m app.worker

On Windows RQ cannot fork, so we use its in-process worker with a timer-based timeout.
In Docker (Linux) the normal forking worker is used.
"""
import logging
import os
import sys

from dotenv import load_dotenv

load_dotenv()

from rq import SimpleWorker, Worker  # noqa: E402
from rq.timeouts import TimerDeathPenalty  # noqa: E402

from app.jobs import QUEUE_NAME, QueueUnavailable, get_redis  # noqa: E402
from app.scan_runner import sweep_old_uploads, sweep_stuck_scans  # noqa: E402

logger = logging.getLogger("app.worker")


class WindowsWorker(SimpleWorker):
    death_penalty_class = TimerDeathPenalty


def main(burst: bool = False) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    try:
        connection = get_redis()
        connection.ping()
    except (QueueUnavailable, Exception) as exc:
        logger.error("cannot reach Redis (%s). Is it running and is REDIS_URL set?", type(exc).__name__)
        return 1
    failed = sweep_stuck_scans()
    if failed:
        logger.warning("marked %s stuck scan(s) as failed", failed)
    sweep_old_uploads()
    worker_class = WindowsWorker if os.name == "nt" else Worker
    worker = worker_class([QUEUE_NAME], connection=connection)
    logger.info("worker ready (%s), waiting for scans", worker_class.__name__)
    worker.work(burst=burst)
    return 0


if __name__ == "__main__":
    sys.exit(main(burst="--burst" in sys.argv))
