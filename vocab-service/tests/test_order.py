from kumo_vocab.detect import RawBalloon
from kumo_vocab.models import Box
from kumo_vocab.order import reading_order


def b(name, x, y, w=200, h=300):
    return RawBalloon(box=Box(x=x, y=y, w=w, h=h), vertical=True, lines=[name])


A = b("A", 1000, 100)  # top right
B = b("B", 100, 120)  # top left, same band
C = b("C", 500, 1500)  # bottom


def names(bs):
    return [x.lines[0] for x in bs]


def test_reading_order_rtl_and_ltr():
    assert names(reading_order([C, B, A], "rtl")) == ["A", "B", "C"]
    assert names(reading_order([C, A, B], "ltr")) == ["B", "A", "C"]


def test_tall_balloon_does_not_merge_distant_bands():
    small_top = b("top", 100, 0, h=100)
    small_low = b("low", 900, 600, h=100)
    assert names(reading_order([small_low, small_top], "rtl")) == ["top", "low"]


def test_empty():
    assert reading_order([], "rtl") == []
