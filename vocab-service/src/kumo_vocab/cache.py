"""SQLite cache of analyzed pages, keyed by (page_hash, direction), and of their translations."""

import json
import logging
import sqlite3
import threading
import time
from pathlib import Path

from .models import PageResult
from .pipeline import RESULT_VERSION

log = logging.getLogger("kumo_vocab")


class PageCache:
    """Each result version has its own tables, so rows of another version are never read."""

    def __init__(self, path: Path):
        self._pages = f"page_v{RESULT_VERSION}"
        self._translations = f"translation_v{RESULT_VERSION}"
        self._lock = threading.Lock()
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            self._conn = self._open(path)
        except sqlite3.DatabaseError:
            aside = path.with_name(f"{path.name}.corrupt-{int(time.time())}")
            log.warning("cache %s is not a valid database; moved to %s", path, aside)
            path.rename(aside)
            self._conn = self._open(path)

    def _open(self, path: Path) -> sqlite3.Connection:
        conn = sqlite3.connect(path, check_same_thread=False)
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute(
                f"CREATE TABLE IF NOT EXISTS {self._pages} (page_hash TEXT NOT NULL,"
                " direction TEXT NOT NULL, result TEXT NOT NULL, created_at INTEGER NOT NULL,"
                " PRIMARY KEY (page_hash, direction))"
            )
            conn.execute(
                f"CREATE TABLE IF NOT EXISTS {self._translations} (page_hash TEXT NOT NULL,"
                " direction TEXT NOT NULL, revision TEXT NOT NULL, result TEXT NOT NULL,"
                " created_at INTEGER NOT NULL, PRIMARY KEY (page_hash, direction, revision))"
            )
            conn.commit()
        except sqlite3.DatabaseError:
            conn.close()
            raise
        return conn

    def get(self, page_hash: str, direction: str) -> PageResult | None:
        with self._lock:
            row = self._conn.execute(
                f"SELECT result FROM {self._pages} WHERE page_hash = ? AND direction = ?",
                (page_hash, direction),
            ).fetchone()
        return PageResult.model_validate_json(row[0]) if row else None

    def put(self, direction: str, result: PageResult) -> None:
        with self._lock:
            self._conn.execute(
                f"INSERT OR REPLACE INTO {self._pages} (page_hash, direction, result, created_at)"
                " VALUES (?, ?, ?, ?)",
                (result.page_hash, direction, result.model_dump_json(), int(time.time())),
            )
            self._conn.commit()

    def get_translation(self, page_hash: str, direction: str, revision: str) -> dict | None:
        with self._lock:
            row = self._conn.execute(
                f"SELECT result FROM {self._translations}"
                " WHERE page_hash = ? AND direction = ? AND revision = ?",
                (page_hash, direction, revision),
            ).fetchone()
        return json.loads(row[0]) if row else None

    def put_translation(
        self, page_hash: str, direction: str, revision: str, texts: dict[str, str]
    ) -> None:
        with self._lock:
            self._conn.execute(
                f"INSERT OR REPLACE INTO {self._translations}"
                " (page_hash, direction, revision, result, created_at) VALUES (?, ?, ?, ?, ?)",
                (
                    page_hash,
                    direction,
                    revision,
                    json.dumps(texts, ensure_ascii=False),
                    int(time.time()),
                ),
            )
            self._conn.commit()
