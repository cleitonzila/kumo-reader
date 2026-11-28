import pytest

from kumo_vocab.tokenize import Tokenizer


@pytest.fixture(scope="module")
def tok():
    return Tokenizer([])


def by_surface(pieces):
    return {p.surface: p for p in pieces}


def test_pieces_cover_the_text_in_order(tok):
    text = "ボンッってなんですかボンッって"
    assert "".join(p.surface for p in tok.pieces(text)) == text


def test_kinds(tok):
    kinds = {p.surface: p.kind for p in tok.pieces("あなたの家が無くなった！")}
    assert kinds["あなた"] == "word"  # pronoun is now a word
    assert kinds["の"] == "grammar"  # 助詞
    assert kinds["た"] == "grammar"  # 助動詞
    assert kinds["！"] == "punct"


def test_proper_noun_is_name(tok):
    assert [p.kind for p in tok.pieces("東京")] == ["name"]


def test_numbers_are_words_and_latin_symbols_punct(tok):
    pieces = by_surface(tok.pieces("３人で１００円!"))
    assert pieces["３"].kind == "word"
    assert pieces["!"].kind == "punct"


def test_conjugated_verb_uses_dictionary_form(tok):
    verb = by_surface(tok.pieces("ご飯を食べた"))["食べ"]
    assert (verb.lemma, verb.pos, verb.reading, verb.kind) == ("食べる", "動詞", "たべる", "word")


def test_loanword_lemma_suffix_stripped(tok):
    assert by_surface(tok.pieces("ペンを買った"))["ペン"].lemma == "ペン"


def test_katakana_flag(tok):
    pieces = by_surface(tok.pieces("ボンッとボタンを押す"))
    assert pieces["ボンッ"].katakana and pieces["ボタン"].katakana
    assert not pieces["押す"].katakana


def test_stoplist_is_a_lookup_only():
    t = Tokenizer(["勉強"])
    assert t.is_stopped("勉強") and not t.is_stopped("する")
    assert "勉強" in [p.lemma for p in t.pieces("勉強する")]  # pieces still cover the text


def test_pieces_is_safe_across_threads(tok):
    import threading

    texts = [
        "ふにふらよ、めぐみんはどこにいるの？" * 3,
        "今日は天気がいいですね。カズマさんと一緒に行きましょう。" * 3,
    ]
    want = {t: [(p.surface, p.pos) for p in tok.pieces(t)] for t in texts}
    bad = []

    def work(text):
        for _ in range(3000):
            got = [(p.surface, p.pos) for p in tok.pieces(text)]
            if got != want[text]:
                bad.append(got)

    threads = [threading.Thread(target=work, args=(t,)) for t in texts]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert bad == []
