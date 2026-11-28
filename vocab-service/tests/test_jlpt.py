from pathlib import Path

from kumo_vocab.jlpt import BUNDLED_JLPT, JlptList


def test_jlpt_level_from_list(tmp_path: Path):
    p = tmp_path / "jlpt.tsv"
    p.write_text("死ぬ\tしぬ\tN5\n生\tなま\tN3\n生\tせい\tN1\n", encoding="utf-8")
    jl = JlptList.load(p)
    assert jl.level("死ぬ", "しぬ") == "N5"
    assert jl.level("生", "せい") == "N1"
    assert jl.level("生", None) == "N3"
    assert jl.level("宇宙人", None) is None


def test_bundled_jlpt_list_loads():
    assert JlptList.load(BUNDLED_JLPT).level("食べる", "たべる") == "N5"


def test_blank_and_malformed_lines_ignored(tmp_path: Path):
    p = tmp_path / "jlpt.tsv"
    p.write_text("\n死ぬ\tしぬ\tN5\nbroken line\n", encoding="utf-8")
    assert JlptList.load(p).level("死ぬ", None) == "N5"
