"""Per-page pipeline: detect, OCR, clean, tokenize, look up."""

import hashlib

from .dictionary import Entry
from .engine import Engine
from .models import Balloon, Direction, PageResult, Token, Word
from .names import Name
from .order import reading_order
from .text import clean_text
from .tokenize import Piece, to_hiragana

# Bump whenever analyze_page can return something else for the same image (detection, text,
# tokens, meanings): the cache then serves no page, and no translation keyed by its balloon ids,
# made by another version.
RESULT_VERSION = 4


def _token(piece: Piece, entry: Entry | None, engine: Engine) -> Token:
    kind = piece.kind
    if kind == "word" and piece.katakana and entry is None:
        kind = "sfx"
    reading = entry.reading if entry else piece.reading
    return Token(
        surface=piece.surface,
        lemma=piece.lemma,
        reading=reading,
        kind=kind,
        pos=piece.pos,
        jlpt=engine.jlpt.level(piece.lemma, reading) if kind == "word" else None,
        meanings=entry.meanings if entry else [],
    )


def analyze_page(image: bytes, engine: Engine, direction: Direction = "rtl") -> PageResult:
    page_hash = hashlib.sha256(image).hexdigest()
    detection = engine.detector.detect(image)
    balloons = [
        Balloon(id=f"b{i}", box=raw.box, vertical=raw.vertical, text=clean_text(raw.lines))
        for i, raw in enumerate(reading_order(detection.balloons, direction))
    ]
    return PageResult(
        page_hash=page_hash,
        width=detection.width,
        height=detection.height,
        balloons=balloons,
        words=_fill(balloons, engine, []),
    )


def apply_names(result: PageResult, names: list[Name], engine: Engine) -> PageResult:
    """`result` with known names as single pieces. Never runs OCR: the balloon
    texts are re-tokenized with the names cut out first. Returns `result` itself when no balloon
    contains a name, and never changes it."""
    active = [n for n in names if n.surface]
    if not any(n.surface in b.text for b in result.balloons for n in active):
        return result
    out = result.model_copy(deep=True)
    for b in out.balloons:
        b.tokens = []
    out.words = _fill(out.balloons, engine, active)
    return out


def _split(text: str, names: list[Name]) -> list[str | Name]:
    """The text cut into plain stretches and names, longest name first at each position."""
    by_length = sorted(names, key=lambda n: len(n.surface), reverse=True)
    parts: list[str | Name] = []
    plain = ""
    i = 0
    while i < len(text):
        hit = next((n for n in by_length if text.startswith(n.surface, i)), None)
        if hit is None:
            plain += text[i]
            i += 1
            continue
        if plain:
            parts.append(plain)
            plain = ""
        parts.append(hit)
        i += len(hit.surface)
    if plain:
        parts.append(plain)
    return parts


def _name_token(name: Name) -> Token:
    return Token(
        surface=name.surface,
        lemma=name.surface,
        reading=to_hiragana(name.surface),
        kind="name",
        pos="名詞",
        jlpt=None,
        meanings=[name.gloss] if name.gloss else [],
        source=name.source,
    )


def _fill(balloons: list[Balloon], engine: Engine, names: list[Name]) -> list[Word]:
    words: dict[str, Word] = {}
    for balloon in balloons:
        for part in _split(balloon.text, names) if names else [balloon.text]:
            if isinstance(part, Name):
                token = _name_token(part)
                balloon.tokens.append(token)
                _add_word(words, balloon, token, common=False)
                continue
            for piece in engine.tokenizer.pieces(part):
                if piece.kind == "punct":
                    balloon.tokens.append(
                        Token(
                            surface=piece.surface,
                            lemma=piece.surface,
                            reading=None,
                            kind="punct",
                            pos=piece.pos,
                            jlpt=None,
                            meanings=[],
                        )
                    )
                    continue
                entry = engine.dictionary.lookup(
                    piece.lemma, piece.reading, piece.kind == "grammar"
                )
                token = _token(piece, entry, engine)
                balloon.tokens.append(token)
                if not engine.tokenizer.is_stopped(token.lemma):
                    _add_word(words, balloon, token, common=entry.common if entry else False)
    return list(words.values())


def _add_word(words: dict[str, Word], balloon: Balloon, token: Token, common: bool) -> None:
    word = words.get(token.lemma)
    if word is None:
        word = words[token.lemma] = Word(
            lemma=token.lemma,
            surface=[],
            reading=token.reading,
            meanings=token.meanings,
            pos=token.pos,
            jlpt=token.jlpt,
            common=common,
            balloon_ids=[],
            sentence=balloon.text,
        )
    if token.surface not in word.surface:
        word.surface.append(token.surface)
    if balloon.id not in word.balloon_ids:
        word.balloon_ids.append(balloon.id)
