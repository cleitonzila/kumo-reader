from kumo_vocab.detect import drop_furigana


def quad(x, y, w, h):
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]


def test_narrow_vertical_line_is_dropped():
    coords = [quad(100, 0, 9, 60), quad(80, 0, 20, 200), quad(55, 0, 20, 180)]
    lines = ["こうま", "紅魔の里に", "攻めて"]
    assert drop_furigana(lines, coords, vertical=True) == ["紅魔の里に", "攻めて"]


def test_horizontal_uses_height():
    coords = [quad(0, 0, 60, 8), quad(0, 10, 200, 20), quad(0, 34, 180, 20)]
    assert drop_furigana(["ふり", "本文", "続き"], coords, vertical=False) == ["本文", "続き"]


def test_single_line_kept():
    assert drop_furigana(["こうま"], [quad(0, 0, 9, 60)], vertical=True) == ["こうま"]


def test_even_lines_kept():
    coords = [quad(0, 0, 20, 100), quad(30, 0, 19, 100)]
    assert drop_furigana(["あ", "い"], coords, vertical=True) == ["あ", "い"]


def test_missing_or_mismatched_coords_keep_lines():
    assert drop_furigana(["あ", "い"], [], vertical=True) == ["あ", "い"]


def test_wide_vertical_line_is_marked_for_reocr():
    from kumo_vocab.detect import wide_lines

    coords = [quad(989, 645, 60, 76), quad(963, 700, 35, 137), quad(923, 700, 34, 216)]
    assert wide_lines(coords, vertical=True) == [0]


def test_no_wide_lines_in_even_or_single_line_blocks():
    from kumo_vocab.detect import wide_lines

    assert wide_lines([quad(0, 0, 60, 76)], vertical=True) == []
    assert wide_lines([quad(0, 0, 30, 76), quad(40, 0, 32, 90)], vertical=True) == []
    assert wide_lines([quad(0, 0, 200, 60), quad(0, 70, 200, 20)], vertical=False) == []


def test_main_column_is_the_right_strip_of_the_line():
    from kumo_vocab.detect import main_column_box

    assert main_column_box(quad(989, 645, 60, 76), median=35) == (1010, 645, 1049, 721)


def test_reocr_is_kept_only_when_it_is_a_prefix():
    from kumo_vocab.detect import keep_reocr

    assert keep_reocr("実はこうま", "実は") == "実は"
    assert keep_reocr("あれ．．．", "あれ") == "あれ"
    assert keep_reocr("カズマ", "カズマ") == "カズマ"
    assert keep_reocr("食事に", "食") == "食事に"  # the dropped tail has kanji: not ruby
    assert keep_reocr("壊して", "嬢して") == "壊して"  # not a prefix: keep the original
    assert keep_reocr("壊して", "") == "壊して"
