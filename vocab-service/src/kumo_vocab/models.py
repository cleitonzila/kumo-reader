"""Wire models for the page analysis result."""

from typing import Literal

from pydantic import BaseModel

Kind = Literal["word", "grammar", "sfx", "name", "punct"]
Direction = Literal["rtl", "ltr"]
NameSource = Literal["auto", "user"]


class Box(BaseModel):
    x: int
    y: int
    w: int
    h: int


class Token(BaseModel):
    """One piece of a balloon's text, in order."""

    surface: str
    lemma: str
    reading: str | None
    kind: Kind
    pos: str
    jlpt: str | None
    meanings: list[str]
    # "auto" (detected from a translation) or "user" (marked by the reader);
    # None for every piece that came from the tokenizer.
    source: NameSource | None = None


class Balloon(BaseModel):
    id: str
    box: Box
    vertical: bool
    text: str
    tokens: list[Token] = []


class Word(BaseModel):
    lemma: str
    surface: list[str]
    reading: str | None
    meanings: list[str]
    pos: str
    jlpt: str | None
    common: bool
    balloon_ids: list[str]
    sentence: str
    in_anki: bool = False


class PageResult(BaseModel):
    page_hash: str
    width: int
    height: int
    balloons: list[Balloon]
    words: list[Word]
