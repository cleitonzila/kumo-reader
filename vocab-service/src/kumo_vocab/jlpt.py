"""JLPT level list: TSV with word, reading, level; no header."""

from pathlib import Path

BUNDLED_JLPT = Path(__file__).resolve().parents[2] / "data" / "jlpt.tsv"
_LEVELS = {"N5", "N4", "N3", "N2", "N1"}


def _easier(a: str | None, b: str) -> str:
    # N5 is the easiest level: keep the higher number.
    return b if a is None or int(b[1]) > int(a[1]) else a


class JlptList:
    def __init__(self, by_pair: dict[tuple[str, str], str], by_word: dict[str, str]):
        self._by_pair = by_pair
        self._by_word = by_word

    @classmethod
    def load(cls, path: Path) -> "JlptList":
        by_pair: dict[tuple[str, str], str] = {}
        by_word: dict[str, str] = {}
        for line in path.read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if len(parts) != 3 or parts[2] not in _LEVELS:
                continue
            word, reading, level = (p.strip() for p in parts)
            by_pair[(word, reading)] = _easier(by_pair.get((word, reading)), level)
            by_word[word] = _easier(by_word.get(word), level)
        return cls(by_pair, by_word)

    def level(self, lemma: str, reading: str | None) -> str | None:
        if reading is not None and (lemma, reading) in self._by_pair:
            return self._by_pair[(lemma, reading)]
        return self._by_word.get(lemma)
