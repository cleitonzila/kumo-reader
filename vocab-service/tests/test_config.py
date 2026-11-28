import json

from kumo_vocab.config import VocabConfig


def test_config_defaults_when_missing(tmp_path):
    c = VocabConfig.load(tmp_path / "nope.json")
    assert (c.service_port, c.stoplist, c.jlpt_path) == (8766, [], None)


def test_config_reads_its_keys_and_ignores_the_apps(tmp_path):
    p = tmp_path / "vocab-config.json"
    shared = {"service_port": 9999, "stoplist": ["する"], "hide_in_anki": True, "anki": 1}
    p.write_text(json.dumps(shared), encoding="utf-8")
    c = VocabConfig.load(p)
    assert (c.service_port, c.stoplist) == (9999, ["する"])


def test_config_invalid_json_falls_back(tmp_path):
    p = tmp_path / "vocab-config.json"
    p.write_text("{not json", encoding="utf-8")
    assert VocabConfig.load(p).service_port == 8766
    p.write_text('{"service_port": "abc"}', encoding="utf-8")
    assert VocabConfig.load(p).service_port == 8766
