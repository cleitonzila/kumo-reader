import threading


def test_lookup_known_word(dictionary):
    entry = dictionary.lookup("死ぬ")
    assert entry is not None
    assert entry.reading == "しぬ"
    assert "to die" in entry.meanings
    assert len(entry.meanings) <= 3
    assert entry.common is True


def test_lookup_unknown_word_returns_none(dictionary):
    assert dictionary.lookup("ぴょぴょぴょ語") is None


def test_lookup_kana_spelling(dictionary):
    entry = dictionary.lookup("ご飯")
    assert entry is not None and entry.reading == "ごはん"


def test_lookup_from_another_thread(dictionary):
    out = []
    t = threading.Thread(target=lambda: out.append(dictionary.lookup("食べる")))
    t.start()
    t.join()
    assert out[0] is not None and out[0].reading == "たべる"


def test_lookup_prefers_entry_matching_reading(dictionary):
    assert dictionary.lookup("方", "ほう").reading == "ほう"
    assert dictionary.lookup("方", "かた").reading == "かた"
    assert dictionary.lookup("方", "ありえない").reading == dictionary.lookup("方").reading


def test_grammar_lookup_uses_particle_senses_not_homophones(dictionary):
    # よ and に as particles must not read as 夜 "evening" or 荷 "load".
    yo = dictionary.lookup("よ", "よ", grammar=True)
    ni = dictionary.lookup("に", "に", grammar=True)
    assert yo is not None and "evening" not in " ".join(yo.meanings)
    assert ni is not None and ni.meanings[0].startswith("at")


def test_grammar_lookup_keeps_auxiliaries(dictionary):
    assert dictionary.lookup("だ", "だ", grammar=True).meanings[0] == "be"


def test_grammar_lookup_without_grammatical_entry_falls_back(dictionary):
    # JMdict files です as an expression, not a copula: keep its meaning rather than none.
    desu = dictionary.lookup("です", "です", grammar=True)
    assert desu is not None and any("be" in m for m in desu.meanings)


def test_meanings_are_not_repeated(dictionary):
    yo = dictionary.lookup("よ", "よ", grammar=True)
    assert len(yo.meanings) == len(set(yo.meanings))
