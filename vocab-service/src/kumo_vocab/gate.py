"""One engine user at a time; synchronous requests go before background work."""

import threading
from collections.abc import Iterator
from contextlib import contextmanager


class PriorityGate:
    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._held = False
        self._sync_waiting = 0

    @contextmanager
    def sync(self) -> Iterator[None]:
        with self._cond:
            self._sync_waiting += 1
            self._cond.wait_for(lambda: not self._held)
            self._sync_waiting -= 1
            self._held = True
        try:
            yield
        finally:
            self._release()

    @contextmanager
    def background(self) -> Iterator[None]:
        with self._cond:
            self._cond.wait_for(lambda: not self._held and self._sync_waiting == 0)
            self._held = True
        try:
            yield
        finally:
            self._release()

    def _release(self) -> None:
        with self._cond:
            self._held = False
            self._cond.notify_all()
