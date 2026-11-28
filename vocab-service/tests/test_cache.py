from kumo_vocab import cache
from kumo_vocab.cache import PageCache
from kumo_vocab.models import Balloon, Box, PageResult, Word
from kumo_vocab.pipeline import RESULT_VERSION


def page(text="x"):
    return PageResult(
        page_hash="h1",
        width=10,
        height=20,
        balloons=[Balloon(id="b0", box=Box(x=0, y=0, w=1, h=1), vertical=True, text=text)],
        words=[
            Word(
                lemma="語",
                surface=["語"],
                reading="ご",
                meanings=["word"],
                pos="名詞",
                jlpt=None,
                common=False,
                balloon_ids=["b0"],
                sentence=text,
            )
        ],
    )


def test_miss_then_hit(tmp_path):
    c = PageCache(tmp_path / "c.db")
    assert c.get("h1", "rtl") is None
    c.put("rtl", page())
    assert c.get("h1", "rtl") == page()


def test_direction_is_part_of_key(tmp_path):
    c = PageCache(tmp_path / "c.db")
    c.put("rtl", page())
    assert c.get("h1", "ltr") is None


def test_survives_reopen(tmp_path):
    PageCache(tmp_path / "c.db").put("rtl", page())
    assert PageCache(tmp_path / "c.db").get("h1", "rtl") == page()


def test_put_twice_replaces(tmp_path):
    c = PageCache(tmp_path / "c.db")
    c.put("rtl", page(text="a"))
    c.put("rtl", page(text="b"))
    assert c.get("h1", "rtl").balloons[0].text == "b"


def test_corrupt_file_is_set_aside(tmp_path):
    db = tmp_path / "vocab-cache.db"
    db.write_bytes(b"this is not sqlite" * 100)
    c = PageCache(db)
    c.put("rtl", page())
    assert c.get("h1", "rtl") == page()
    assert list(tmp_path.glob("vocab-cache.db.corrupt-*"))


def test_translation_round_trip_keyed_by_revision(tmp_path):
    c = PageCache(tmp_path / "c.db")
    assert c.get_translation("h", "rtl", "r1") is None
    c.put_translation("h", "rtl", "r1", {"b0": "Hi"})
    assert c.get_translation("h", "rtl", "r1") == {"b0": "Hi"}
    assert c.get_translation("h", "rtl", "r2") is None


def test_results_of_the_previous_version_are_not_served(tmp_path, monkeypatch):
    monkeypatch.setattr(cache, "RESULT_VERSION", RESULT_VERSION - 1)
    old = PageCache(tmp_path / "c.db")
    old.put("rtl", page())
    old.put_translation("h1", "rtl", "r1", {"b0": "Hi"})
    monkeypatch.undo()
    c = PageCache(tmp_path / "c.db")
    assert c.get("h1", "rtl") is None and c.get_translation("h1", "rtl", "r1") is None
