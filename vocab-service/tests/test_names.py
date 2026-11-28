import pytest

from kumo_vocab.names import NameStore, detect_names, romaji
from kumo_vocab.pipeline import analyze_page

from conftest import png_bytes


def test_romaji():
    assert romaji("ふにふら") == "funifura"
    assert romaji("めぐみん") == "megumin"
    assert romaji("ゆんゆん") == "yunyun"
    assert romaji("カズマ") == "kazuma"
    assert romaji("かっぱ") == "kappa"
    assert romaji("カード") == "kaado"
    assert romaji("しょう") == "shou"
    assert romaji("ちゃん") == "chan"


def test_store_round_trip(tmp_path):
    s = NameStore(tmp_path / "n.db")
    assert s.add_auto("ふにふら", "Funifura") is True
    assert s.add_auto("ふにふら", "Funifura") is False
    [n] = s.active()
    assert (n.surface, n.gloss, n.source) == ("ふにふら", "Funifura", "auto")
    assert s.remove("ふにふら") is True
    assert s.active() == []
    assert s.add_auto("ふにふら", "Funifura") is False
    assert s.add_user("ふにふら").source == "user"
    assert [n.source for n in s.active()] == ["user"]
    assert s.remove("ふにふら") is True
    assert s.add_auto("ふにふら", "Funifura") is True, "a hand-marked name is deleted, not rejected"
    assert s.remove("x") is False


def test_store_persists(tmp_path):
    NameStore(tmp_path / "n.db").add_user("ゆんゆん")
    assert [n.surface for n in NameStore(tmp_path / "n.db").active()] == ["ゆんゆん"]


@pytest.fixture
def detect(make_engine, dictionary):
    """detect_names on a page with one balloon of `text`, translated as `english`."""

    def _detect(text, english=None):
        page = analyze_page(png_bytes(), make_engine(text))
        return detect_names(page, {"b0": english} if english else {}, dictionary)

    return _detect


def test_detects_fragmented_kana_name(detect):
    assert detect("ふにふらよ！", "Funi-furayo!") == [("ふにふら", "Funifura")]


def test_detects_misspelled_name(detect):
    assert ("めぐみん", "Megumin") in detect("めぐみんって言いかけた", "You almost said Magumin!")


def test_ignores_ordinary_words(detect):
    assert detect("覚えなさいよ", "Remember it, Kazuma!") == []


def test_needs_translation(detect):
    assert detect("ふにふらよ！") == []


# Real Konosuba v21 balloons that went wrong in the first run on the book.


def test_name_glued_to_a_particle_in_the_translation(detect):
    found = detect("ふにふらよふにふら!", "Funi-furayo funi-furayo!")
    assert found == [("ふにふら", "Funifura")]


def test_dictionary_words_are_not_names(detect):
    assert (
        detect("紅魔族の中でもあまりバッとしない", "Not flashy even among the Crimson Demons") == []
    )


def test_names_the_tokenizer_knows_are_not_extended(detect):
    assert detect("カズマには教えておいた方が", "It seems best to tell Kazuma.") == []


@pytest.mark.parametrize(
    "text,english",
    [
        ("うわあああ", "Uwaaaah!"),
        ("のおおお", "Noooo!"),
        ("ひいいい", "Hiiiii!"),
        ("きゃあああ", "Kyaaaa!"),
    ],
)
def test_drawn_out_exclamations_are_not_names(detect, text, english):
    assert detect(text, english) == []
