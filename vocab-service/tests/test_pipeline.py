import hashlib
import io

import pytest
from PIL import Image

from kumo_vocab.detect import FakeDetector, InvalidImage, RawBalloon
from kumo_vocab.engine import Engine
from kumo_vocab.models import Box
from kumo_vocab.pipeline import analyze_page

from conftest import balloon, png_bytes


def test_page_hash_is_sha256_of_bytes(make_engine):
    img = png_bytes()
    assert analyze_page(img, make_engine()).page_hash == hashlib.sha256(img).hexdigest()


def test_width_height_from_image(make_engine):
    r = analyze_page(png_bytes(321, 456), make_engine())
    assert (r.width, r.height) == (321, 456)


def test_words_aggregated_by_lemma(make_engine):
    r = analyze_page(
        png_bytes(), make_engine(balloon("死んでいる", x=300), balloon("死ぬな", x=100))
    )
    shinu = [w for w in r.words if w.lemma == "死ぬ"]
    assert len(shinu) == 1
    w = shinu[0]
    assert w.surface == ["死ん", "死ぬ"]
    assert w.balloon_ids == ["b0", "b1"]
    assert w.sentence == "死んでいる"
    assert w.reading == "しぬ"
    assert w.jlpt == "N5"
    assert w.common is True
    assert "to die" in w.meanings


def test_balloon_ids_follow_reading_order(make_engine):
    r = analyze_page(png_bytes(), make_engine(balloon("左", x=10), balloon("右", x=500)))
    assert [(b.id, b.text) for b in r.balloons] == [("b0", "右"), ("b1", "左")]


def test_word_without_dictionary_entry_has_empty_meanings(make_engine):
    r = analyze_page(png_bytes(), make_engine(balloon("ピョロペッパラ")))
    assert r.words, "nonce word should survive as a noun"
    w = r.words[0]
    assert w.meanings == []
    assert w.common is False


def test_no_text_page(make_engine):
    r = analyze_page(png_bytes(), make_engine())
    assert r.balloons == [] and r.words == []


def test_punctuation_only_balloon_has_no_words(make_engine):
    r = analyze_page(png_bytes(), make_engine(balloon("……！？", x=300), balloon("", x=100)))
    assert [b.id for b in r.balloons] == ["b0", "b1"]
    assert r.words == []


def test_invalid_bytes_raise_invalid_image(make_engine):
    full = png_bytes()
    for bad in (b"", b"not an image", full[: len(full) // 2]):
        with pytest.raises(InvalidImage):
            analyze_page(bad, make_engine())


def _encoded(mode, fmt):
    buf = io.BytesIO()
    img = Image.new(mode, (64, 48))
    img.save(buf, fmt)
    return buf.getvalue()


def test_non_rgb_images_are_accepted(make_engine):
    for mode, fmt in [
        ("L", "PNG"),
        ("RGBA", "PNG"),
        ("P", "GIF"),
        ("CMYK", "JPEG"),
        ("RGB", "WEBP"),
    ]:
        r = analyze_page(_encoded(mode, fmt), make_engine(balloon("食べた")))
        assert (r.width, r.height) == (64, 48), (mode, fmt)


def test_text_is_cleaned(make_engine):
    r = analyze_page(
        png_bytes(),
        make_engine(
            RawBalloon(box=Box(x=0, y=0, w=1, h=1), vertical=True, lines=["お前は ", "死ぬ"])
        ),
    )
    assert r.balloons[0].text == "お前は死ぬ"


def test_homograph_uses_tokenizer_reading(make_engine):
    r = analyze_page(png_bytes(), make_engine(balloon("この方が早い")))
    hou = next(w for w in r.words if w.lemma == "方")
    assert hou.reading == "ほう"


def test_balloon_tokens_cover_text_and_classify_sfx(make_engine):
    page = analyze_page(png_bytes(), make_engine(balloon("家がボンッてなって無くなった！")))
    b = page.balloons[0]
    assert "".join(t.surface for t in b.tokens) == b.text
    kinds = {t.surface: t.kind for t in b.tokens}
    assert kinds["ボンッ"] == "sfx" and kinds["が"] == "grammar" and kinds["!"] == "punct"
    assert all(w.lemma != "!" for w in page.words)  # punct never in words
    assert any(w.lemma == "が" for w in page.words)  # grammar is in words


def test_katakana_word_in_dictionary_stays_word(make_engine):
    page = analyze_page(png_bytes(), make_engine(balloon("ボタンを押す")))
    assert {t.surface: t.kind for t in page.balloons[0].tokens}["ボタン"] == "word"


def test_grammar_gets_dictionary_meanings(make_engine):
    page = analyze_page(png_bytes(), make_engine(balloon("家が")))
    ga = next(t for t in page.balloons[0].tokens if t.surface == "が")
    assert ga.meanings  # JMdict has an entry for the particle


def test_token_carries_reading_and_jlpt(make_engine):
    page = analyze_page(png_bytes(), make_engine(balloon("死んでいる")))
    shin = next(t for t in page.balloons[0].tokens if t.surface == "死ん")
    assert (shin.lemma, shin.reading, shin.jlpt, shin.kind) == ("死ぬ", "しぬ", "N5", "word")


def test_stopped_lemma_stays_a_token_but_not_a_word(dictionary, jlpt):
    from kumo_vocab.tokenize import Tokenizer

    engine = Engine(FakeDetector([balloon("勉強する")]), Tokenizer(["勉強"]), dictionary, jlpt)
    page = analyze_page(png_bytes(), engine)
    assert "勉強" in [t.lemma for t in page.balloons[0].tokens]
    assert "勉強" not in [w.lemma for w in page.words]


def test_particles_get_particle_meanings(make_engine):
    r = analyze_page(png_bytes(), make_engine(balloon("覚えなさいよ")))
    yo = next(t for t in r.balloons[0].tokens if t.surface == "よ")
    assert yo.kind == "grammar"
    assert "evening" not in " ".join(yo.meanings)


def _names(*pairs):
    from kumo_vocab.names import Name

    return [Name(s, g, src) for s, g, src in pairs]


def test_apply_names_merges_name_pieces(make_engine):
    from kumo_vocab.pipeline import apply_names

    engine = make_engine(balloon("ふにふらよ！"))
    r = analyze_page(png_bytes(), engine)
    out = apply_names(r, _names(("ふにふら", "Funifura", "auto")), engine)
    toks = out.balloons[0].tokens
    assert [t.surface for t in toks] == ["ふにふら", "よ", "!"]
    first = toks[0]
    assert (first.kind, first.source, first.meanings, first.reading) == (
        "name",
        "auto",
        ["Funifura"],
        "ふにふら",
    )
    lemmas = [w.lemma for w in out.words]
    assert "ふにふら" in lemmas and "ふ" not in lemmas
    assert [t.surface for t in r.balloons[0].tokens][0] == "ふ", "the cached result is untouched"


def test_apply_names_every_occurrence_longest_first(make_engine):
    from kumo_vocab.pipeline import apply_names

    engine = make_engine(balloon("ゆんゆんとゆんゆん"))
    r = analyze_page(png_bytes(), engine)
    names = _names(("ゆんゆん", "Yunyun", "user"), ("ゆん", "Yun", "auto"))
    out = apply_names(r, names, engine)
    assert [t.surface for t in out.balloons[0].tokens] == ["ゆんゆん", "と", "ゆんゆん"]


def test_apply_names_without_match_returns_same_object(make_engine):
    from kumo_vocab.pipeline import apply_names

    engine = make_engine(balloon("ふにふらよ！"))
    r = analyze_page(png_bytes(), engine)
    assert apply_names(r, _names(("めぐみん", "Megumin", "auto")), engine) is r
