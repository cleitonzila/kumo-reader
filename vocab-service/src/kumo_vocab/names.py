"""Character names: a global list the reader can correct, and detection from translations.

No dictionary knows a manga's own cast, so the tokenizer cuts invented names into
nonsense (ふにふら → ふ + に + ふら). The English translation usually spells them right, so a kana run
whose romaji matches a capitalized English word becomes a name.
"""

import re
import sqlite3
import threading
import time
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path

from .dictionary import Dictionary
from .models import NameSource, PageResult, Token
from .tokenize import to_hiragana

THRESHOLD = 0.85
MIN_LETTERS = 4
MAX_RUN = 6

SCHEMA = """
CREATE TABLE IF NOT EXISTS names_v1 (
    surface    TEXT PRIMARY KEY,
    gloss      TEXT,
    source     TEXT NOT NULL,
    rejected   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
)
"""

_BASE = {
    **dict(zip("あいうえお", ["a", "i", "u", "e", "o"], strict=True)),
    **dict(zip("かきくけこ", ["ka", "ki", "ku", "ke", "ko"], strict=True)),
    **dict(zip("がぎぐげご", ["ga", "gi", "gu", "ge", "go"], strict=True)),
    **dict(zip("さしすせそ", ["sa", "shi", "su", "se", "so"], strict=True)),
    **dict(zip("ざじずぜぞ", ["za", "ji", "zu", "ze", "zo"], strict=True)),
    **dict(zip("たちつてと", ["ta", "chi", "tsu", "te", "to"], strict=True)),
    **dict(zip("だぢづでど", ["da", "ji", "zu", "de", "do"], strict=True)),
    **dict(zip("なにぬねの", ["na", "ni", "nu", "ne", "no"], strict=True)),
    **dict(zip("はひふへほ", ["ha", "hi", "fu", "he", "ho"], strict=True)),
    **dict(zip("ばびぶべぼ", ["ba", "bi", "bu", "be", "bo"], strict=True)),
    **dict(zip("ぱぴぷぺぽ", ["pa", "pi", "pu", "pe", "po"], strict=True)),
    **dict(zip("まみむめも", ["ma", "mi", "mu", "me", "mo"], strict=True)),
    **dict(zip("やゆよ", ["ya", "yu", "yo"], strict=True)),
    **dict(zip("らりるれろ", ["ra", "ri", "ru", "re", "ro"], strict=True)),
    **dict(zip("わゐゑをん", ["wa", "i", "e", "o", "n"], strict=True)),
    **dict(zip("ぁぃぅぇぉゔ", ["a", "i", "u", "e", "o", "vu"], strict=True)),
}
_SMALL_Y = {"ゃ": "a", "ゅ": "u", "ょ": "o"}
_KANA = re.compile(r"[ぁ-ゖァ-ヺー]+")
_ENGLISH = re.compile(r"[A-Z][A-Za-z'-]+")
# Sentence-final particles a translation can glue to a romanized name ("Funi-furayo").
_GLUED = ("yo", "ne", "na", "no", "ni", "wa", "ga", "to", "mo", "sa", "ka", "zo", "ze", "ya")


def romaji(kana: str) -> str:
    """Hepburn romaji of a kana string: っ doubles the next consonant, ー repeats the vowel."""
    text = to_hiragana(kana)
    out: list[str] = []
    double = False
    i = 0
    while i < len(text):
        c = text[i]
        nxt = text[i + 1] if i + 1 < len(text) else ""
        if c == "っ":
            double = True
            i += 1
            continue
        if c == "ー":
            if out and out[-1]:
                out.append(out[-1][-1])
            i += 1
            continue
        syl = _BASE.get(c, "")
        if nxt in _SMALL_Y and syl:
            stem = syl[:-1]
            syl = (stem if stem in ("sh", "ch", "j") else stem + "y") + _SMALL_Y[nxt]
            i += 1
        if double and syl:
            syl = ("t" if syl.startswith("ch") else syl[0]) + syl
        double = False
        out.append(syl)
        i += 1
    return "".join(out)


@dataclass(frozen=True)
class Name:
    surface: str
    gloss: str | None
    source: NameSource


def gloss_for(surface: str) -> str | None:
    return romaji(surface).capitalize() if _KANA.fullmatch(surface) else None


class NameStore:
    """The global name list. A rejected automatic name stays, so it is never detected again."""

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        with self._lock:
            self._conn.execute(SCHEMA)
            self._conn.commit()

    def active(self) -> list[Name]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT surface, gloss, source FROM names_v1 WHERE rejected = 0 ORDER BY surface"
            ).fetchall()
        return [Name(s, g, src) for s, g, src in rows]

    def add_auto(self, surface: str, gloss: str | None) -> bool:
        """False for a name already known, rejected ones included."""
        with self._lock:
            cur = self._conn.execute(
                "INSERT OR IGNORE INTO names_v1 (surface, gloss, source, rejected, created_at) "
                "VALUES (?, ?, 'auto', 0, ?)",
                (surface, gloss, int(time.time())),
            )
            self._conn.commit()
        return cur.rowcount == 1

    def add_user(self, surface: str) -> Name:
        name = Name(surface, gloss_for(surface), "user")
        with self._lock:
            self._conn.execute(
                "INSERT OR REPLACE INTO names_v1 (surface, gloss, source, rejected, created_at) "
                "VALUES (?, ?, 'user', 0, ?)",
                (surface, name.gloss, int(time.time())),
            )
            self._conn.commit()
        return name

    def remove(self, surface: str) -> bool:
        with self._lock:
            cur = self._conn.execute(
                "UPDATE names_v1 SET rejected = 1 WHERE surface = ? AND source = 'auto' "
                "AND rejected = 0",
                (surface,),
            )
            if cur.rowcount == 0:
                cur = self._conn.execute(
                    "DELETE FROM names_v1 WHERE surface = ? AND source = 'user'", (surface,)
                )
            self._conn.commit()
        return cur.rowcount == 1


def _english_words(translation: str) -> list[str]:
    words = []
    for w in _ENGLISH.findall(translation):
        w = re.sub(r"'s$", "", w).replace("-", "").replace("'", "").lower()
        if not w:
            continue
        words.append(w)
        for p in _GLUED:
            if w.endswith(p) and len(w) - len(p) >= MIN_LETTERS:
                words.append(w[: -len(p)])
    return words


def _candidates(tokens: list[Token]) -> list[tuple[int, int]]:
    spans = []
    for i, t in enumerate(tokens):
        if t.kind == "sfx":
            spans.append((i, i + 1))
        for j in range(i + 2, min(i + MAX_RUN, len(tokens)) + 1):
            run = tokens[i:j]
            # A piece the tokenizer already calls a name is not extended (カズマ + に ≈ "Kazuma").
            if any(r.kind in ("punct", "name") or not _KANA.fullmatch(r.surface) for r in run):
                break
            if any(len(r.surface) <= 2 for r in run):
                spans.append((i, j))
    return spans


def detect_names(
    page: PageResult, translations: dict[str, str], dictionary: Dictionary
) -> list[tuple[str, str | None]]:
    """(surface, gloss) for kana runs whose romaji matches a capitalized English word. Runs the
    dictionary knows are words (で + も is でも, not "Demo"): when unsure, do nothing."""
    found: list[tuple[str, str | None]] = []
    for balloon in page.balloons:
        english = _english_words(translations.get(balloon.id, ""))
        if not english:
            continue
        tokens = balloon.tokens
        scored = []
        for i, j in _candidates(tokens):
            surface = "".join(t.surface for t in tokens[i:j])
            r = romaji(surface)
            # Drawn-out cries (うわあああ ≈ "Uwaaaah") are long only by repetition: count letters
            # with repeats collapsed (uwaaaa → uwa).
            if len(re.sub(r"(.)\1+", r"\1", r)) < MIN_LETTERS:
                continue
            if dictionary.lookup(surface) is not None:
                continue
            ratio = max(SequenceMatcher(None, r, w).ratio() for w in english)
            if ratio >= THRESHOLD:
                # A run ending in a particle (ふにふら + よ ≈ "Funi-furayo") loses to the bare name.
                ends_in_grammar = tokens[j - 1].kind == "grammar" and j - i > 1
                scored.append(((not ends_in_grammar, ratio, j - i), i, j, surface))
        taken: set[int] = set()
        for _, i, j, surface in sorted(scored, reverse=True):
            if taken & set(range(i, j)):
                continue
            taken |= set(range(i, j))
            pair = (surface, gloss_for(surface))
            if pair not in found:
                found.append(pair)
    return found


def record_names(
    store: NameStore, page: PageResult, translations: dict[str, str], dictionary: Dictionary
) -> bool:
    """Saves the names found in a translated page; True when any is new."""
    added = False
    for surface, gloss in detect_names(page, translations, dictionary):
        added = store.add_auto(surface, gloss) or added
    return added
