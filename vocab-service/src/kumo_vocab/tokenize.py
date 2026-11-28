"""Every morpheme of a balloon, in order, with its kind."""

import re
import threading
from collections.abc import Iterable
from dataclasses import dataclass

import fugashi

from .models import Kind

GRAMMAR_POS = {"助詞", "助動詞"}
PUNCT_POS = {"補助記号", "記号", "空白"}
_JAPANESE = re.compile(r"[぀-ヿ一-鿿々]")
_NUMBER = re.compile(r"[0-9０-９]")
_KATAKANA = re.compile(r"[ァ-ヶッー]+")


@dataclass(frozen=True)
class Piece:
    surface: str
    lemma: str
    reading: str | None
    pos: str
    kind: Kind
    katakana: bool


def to_hiragana(text: str) -> str:
    return "".join(chr(ord(c) - 0x60) if "ァ" <= c <= "ヶ" else c for c in text)


def _field(feature, name: str) -> str | None:
    value = getattr(feature, name, None)
    return value if value and value != "*" else None


def _kind(surface: str, pos1: str, pos2: str | None) -> Kind:
    if pos1 in PUNCT_POS or not (_JAPANESE.search(surface) or _NUMBER.search(surface)):
        return "punct"
    if pos1 in GRAMMAR_POS:
        return "grammar"
    if pos1 == "名詞" and pos2 == "固有名詞":
        return "name"
    return "word"


class Tokenizer:
    def __init__(self, stoplist: Iterable[str]):
        self._stop = set(stoplist)
        self._tagger = fugashi.Tagger()
        # The tagger is not thread-safe, and names are applied to pages served outside the gate.
        self._lock = threading.Lock()

    def is_stopped(self, lemma: str) -> bool:
        return lemma in self._stop

    def pieces(self, text: str) -> list[Piece]:
        with self._lock:
            return self._pieces(text)

    def _pieces(self, text: str) -> list[Piece]:
        out: list[Piece] = []
        for word in self._tagger(text):
            f = word.feature
            # orthBase keeps the spelling used in the text (ご飯, いる); lemma normalizes
            # to kanji (御飯, 居る) and tags loanwords (ペン-pen).
            lemma = _field(f, "orthBase") or (_field(f, "lemma") or "").split("-")[0]
            lemma = lemma or word.surface
            kana = _field(f, "kanaBase")
            out.append(
                Piece(
                    surface=word.surface,
                    lemma=lemma,
                    reading=to_hiragana(kana) if kana else None,
                    pos=f.pos1,
                    kind=_kind(word.surface, f.pos1, _field(f, "pos2")),
                    katakana=bool(_KATAKANA.fullmatch(word.surface)),
                )
            )
        return out
