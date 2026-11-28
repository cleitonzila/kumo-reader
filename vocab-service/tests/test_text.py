from kumo_vocab.text import clean_text


def test_clean_text_joins_lines_and_strips_spaces():
    assert clean_text(["お前は ", "もう　死んでいる"]) == "お前はもう死んでいる"


def test_clean_text_nfkc():
    assert clean_text(["ＡＢＣ１２３"]) == "ABC123"
    assert clean_text(["ｶﾀｶﾅ"]) == "カタカナ"
