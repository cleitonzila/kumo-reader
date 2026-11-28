"""Background analysis of upcoming pages, one worker, below synchronous requests."""

import hashlib
import logging
import threading
from collections import deque

from .detect import InvalidImage
from .service import NotReady, Pages

log = logging.getLogger("kumo_vocab")


class PrefetchQueue:
    """Jobs submitted before `start` wait; the service starts the worker once the models are ready."""

    def __init__(self, pages: Pages):
        self._pages = pages
        self._jobs: deque[tuple[str, str, bytes]] = deque()
        self._keys: set[tuple[str, str]] = set()
        self._cond = threading.Condition()
        self._stopped = False
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="kumo-prefetch", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        with self._cond:
            self._stopped = True
            self._cond.notify_all()
        if self._thread:
            self._thread.join(5)

    def submit(self, images: list[bytes], direction: str) -> int:
        queued = 0
        with self._cond:
            for data in images:
                key = (hashlib.sha256(data).hexdigest(), direction)
                if key in self._keys or self._pages.cache.get(*key) is not None:
                    continue
                self._jobs.append((key[0], direction, data))
                self._keys.add(key)
                queued += 1
            self._cond.notify_all()
        return queued

    def clear(self) -> int:
        with self._cond:
            n = len(self._jobs)
            self._jobs.clear()
            self._keys.clear()
            return n

    def _next(self) -> tuple[str, str, bytes] | None:
        with self._cond:
            self._cond.wait_for(lambda: self._jobs or self._stopped)
            if self._stopped:
                return None
            job = self._jobs.popleft()
            self._keys.discard((job[0], job[1]))
            return job

    def _run(self) -> None:
        while (job := self._next()) is not None:
            page_hash, direction, data = job
            try:
                self._pages.analyze(data, direction, background=True)
                # A separate turn of the gate, so a page the reader asks for cuts in between.
                self._pages.translate(data, direction, background=True)
            except NotReady:
                pass  # no translator (yet, or on this platform): the page is analyzed anyway
            except InvalidImage as e:
                log.warning("prefetch: dropped invalid image %s: %s", page_hash[:12], e)
            except Exception:
                log.exception("prefetch: analysis failed for %s", page_hash[:12])
