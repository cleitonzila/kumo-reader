"""The service's state, and every way to get a page: from the cache, or computed under the gate."""

import hashlib
import threading
from dataclasses import dataclass
from typing import Any

from .cache import PageCache
from .engine import Engine
from .gate import PriorityGate
from .models import Direction, PageResult
from .names import NameStore, record_names
from .pipeline import analyze_page, apply_names
from .translate import Translator, translate_balloons


class Status:
    """Service state shared between the loader thread, the worker and the routes."""

    def __init__(self, state: str = "loading") -> None:
        self._lock = threading.Lock()
        self.state = state
        self.reason: str | None = None
        self.device: str | None = None
        self.engine: Engine | None = None
        # translation has its own lifecycle: it never changes the vocabulary state
        self.translation = "loading"
        self.translation_reason: str | None = None
        self.translator: Translator | None = None

    def set_ready(self, engine: Engine, device: str) -> None:
        with self._lock:
            self.engine, self.device, self.state, self.reason = engine, device, "ready", None

    def set_unavailable(self, reason: str) -> None:
        with self._lock:
            self.state, self.reason = "unavailable", reason

    def set_translation_ready(self, translator: Translator) -> None:
        with self._lock:
            self.translator, self.translation, self.translation_reason = translator, "ready", None

    def set_translation_unavailable(self, reason: str) -> None:
        with self._lock:
            self.translator, self.translation, self.translation_reason = None, "unavailable", reason

    def ready_translator(self) -> Translator | None:
        with self._lock:
            return self.translator if self.translation == "ready" else None

    def ready_engine(self) -> Engine | None:
        with self._lock:
            return self.engine if self.state == "ready" else None


class NotReady(Exception):
    def __init__(self, code: str, message: str):
        self.code, self.message = code, message


@dataclass
class Pages:
    status: Status
    cache: PageCache
    gate: PriorityGate
    names: NameStore

    def analyze(self, data: bytes, direction: Direction, *, background: bool = False) -> PageResult:
        """The cached page, else analyzed. A cached page is served before the models are ready."""
        page_hash = hashlib.sha256(data).hexdigest()
        cached = self.cache.get(page_hash, direction)
        if cached is not None:
            return cached
        engine = self._engine()
        with self._turn(background):
            return self._analyzed(page_hash, data, direction, engine)

    def translate(
        self, data: bytes, direction: Direction, *, background: bool = False
    ) -> dict[str, Any]:
        """English per balloon id, and whether that found a new name."""
        page_hash = hashlib.sha256(data).hexdigest()
        engine = self._engine()
        translator = self.status.ready_translator()
        if translator is None:
            raise NotReady(
                "translation_not_ready", f"translation is not ready ({self.status.translation})"
            )
        with self._turn(background):
            page = self._analyzed(page_hash, data, direction, engine)
            texts = self.cache.get_translation(page_hash, direction, translator.revision)
            if texts is None:
                texts = translate_balloons(page, translator)
                self.cache.put_translation(page_hash, direction, translator.revision, texts)
        # Also on a cached translation, so pages translated before names existed yield them.
        added = record_names(self.names, page, texts, engine.dictionary)
        return {"page_hash": page_hash, "translations": texts, "names_added": added}

    def serve(self, result: PageResult) -> dict[str, Any]:
        """The page with known names as single pieces; unchanged before ready."""
        engine = self.status.ready_engine()
        if engine is not None:
            result = apply_names(result, self.names.active(), engine)
        return result.model_dump()

    def _engine(self) -> Engine:
        engine = self.status.ready_engine()
        if engine is None:
            raise NotReady("models_not_ready", f"models are not ready ({self.status.state})")
        return engine

    def _turn(self, background: bool):
        return self.gate.background() if background else self.gate.sync()

    def _analyzed(
        self, page_hash: str, data: bytes, direction: Direction, engine: Engine
    ) -> PageResult:
        # Checked again inside the gate: another request may have analyzed it while this waited.
        page = self.cache.get(page_hash, direction)
        if page is None:
            page = analyze_page(data, engine, direction)
            self.cache.put(direction, page)
        return page
