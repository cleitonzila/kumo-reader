"""Reading order of balloons on a page."""

from .detect import RawBalloon
from .models import Direction


def _overlap(a: RawBalloon, top: int, bottom: int) -> bool:
    a_top, a_bottom = a.box.y, a.box.y + a.box.h
    shared = min(a_bottom, bottom) - max(a_top, top)
    shorter = min(a.box.h, bottom - top)
    return shorter > 0 and shared >= 0.5 * shorter


def reading_order(balloons: list[RawBalloon], direction: Direction) -> list[RawBalloon]:
    """Bands top to bottom; inside a band right-to-left for rtl, left-to-right for ltr."""
    bands: list[tuple[int, int, list[RawBalloon]]] = []
    for b in sorted(balloons, key=lambda b: b.box.y):
        for i, (top, bottom, members) in enumerate(bands):
            if _overlap(b, top, bottom):
                members.append(b)
                bands[i] = (min(top, b.box.y), max(bottom, b.box.y + b.box.h), members)
                break
        else:
            bands.append((b.box.y, b.box.y + b.box.h, [b]))
    out: list[RawBalloon] = []
    for _, _, members in bands:
        members.sort(key=lambda b: b.box.x + b.box.w / 2, reverse=direction == "rtl")
        out.extend(members)
    return out
