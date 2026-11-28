"""Offline JMdict lookup."""

import threading
from dataclasses import dataclass
from functools import lru_cache

from jamdict import Jamdict

COMMON_TAGS = {"news1", "ichi1", "spec1", "spec2", "gai1"}
MAX_MEANINGS = 3
# JMdict parts of speech that fit a 助詞/助動詞 piece.
GRAMMAR_POS = {"particle", "auxiliary", "auxiliary verb", "auxiliary adjective", "copula"}


@dataclass(frozen=True)
class Entry:
    reading: str
    meanings: list[str]
    common: bool


class Dictionary:
    """JMdict via jamdict. jamdict keeps SQLite handles, so each thread gets its own."""

    def __init__(self) -> None:
        self._local = threading.local()
        self.lookup = lru_cache(maxsize=20_000)(self._lookup)

    def _jam(self) -> Jamdict:
        jam = getattr(self._local, "jam", None)
        if jam is None:
            jam = self._local.jam = Jamdict()
        return jam

    def _lookup(
        self, lemma: str, reading: str | None = None, grammar: bool = False
    ) -> Entry | None:
        """First JMdict entry for `lemma`, preferring one whose kana matches `reading`.

        With `grammar`, only particle/auxiliary senses count: よ the particle is not 夜.
        """
        result = self._jam().lookup(lemma, strict_lookup=True, lookup_chars=False)
        entries = result.entries
        if grammar:
            only = [e for e in entries if any(_grammatical(s) for s in e.senses)]
            # です has no particle/auxiliary sense in JMdict: then the plain entry is better
            # than no meaning at all.
            if only:
                entries = only
            else:
                grammar = False
        if not entries:
            return None
        matching = [e for e in entries if reading and any(k.text == reading for k in e.kana_forms)]
        e = matching[0] if matching else entries[0]
        senses = [s for s in e.senses if s.gloss and (not grammar or _grammatical(s))]
        meanings = list(dict.fromkeys(s.gloss[0].text for s in senses))[:MAX_MEANINGS]
        forms = list(e.kanji_forms) + list(e.kana_forms)
        common = any(COMMON_TAGS & set(f.pri) for f in forms)
        if matching:
            kana = reading
        else:
            kana = e.kana_forms[0].text if e.kana_forms else lemma
        return Entry(reading=kana, meanings=meanings, common=common)


def _grammatical(sense) -> bool:
    return bool(GRAMMAR_POS & set(sense.pos))
