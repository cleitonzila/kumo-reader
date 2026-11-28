from kumo_vocab.models import Balloon, Box, PageResult, Word


def test_page_result_json_keys_match_spec():
    page = PageResult(
        page_hash="abc",
        width=1654,
        height=2339,
        balloons=[
            Balloon(
                id="b0",
                box=Box(x=120, y=340, w=180, h=420),
                vertical=True,
                text="お前はもう死んでいる",
            )
        ],
        words=[
            Word(
                lemma="死ぬ",
                surface=["死んで"],
                reading="しぬ",
                meanings=["to die", "to pass away"],
                pos="動詞",
                jlpt="N5",
                common=True,
                balloon_ids=["b0"],
                sentence="お前はもう死んでいる",
            )
        ],
    )
    d = page.model_dump()
    assert set(d) == {"page_hash", "width", "height", "balloons", "words"}
    assert set(d["balloons"][0]) == {"id", "box", "vertical", "text", "tokens"}
    assert set(d["balloons"][0]["box"]) == {"x", "y", "w", "h"}
    assert set(d["words"][0]) == {
        "lemma",
        "surface",
        "reading",
        "meanings",
        "pos",
        "jlpt",
        "common",
        "balloon_ids",
        "sentence",
        "in_anki",
    }
    assert d["words"][0]["in_anki"] is False
