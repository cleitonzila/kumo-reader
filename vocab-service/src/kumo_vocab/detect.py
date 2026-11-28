"""Balloon detection + OCR contract, with a fake for tests and the mokuro implementation."""

import io
import math
import re
import statistics
from dataclasses import dataclass
from typing import Protocol

from PIL import Image

from .models import Box


class InvalidImage(Exception):
    """The uploaded bytes are not a decodable image."""


@dataclass(frozen=True)
class RawBalloon:
    box: Box
    vertical: bool
    lines: list[str]


@dataclass(frozen=True)
class Detection:
    width: int
    height: int
    balloons: list[RawBalloon]


class Detector(Protocol):
    device: str

    def detect(self, image: bytes) -> Detection: ...


def image_size(image: bytes) -> tuple[int, int]:
    """Fully decode the image (catches truncation) and return (width, height)."""
    try:
        with Image.open(io.BytesIO(image)) as img:
            img.load()
            return img.size
    except Exception as e:  # PIL raises many types for bad input
        raise InvalidImage(str(e) or "not an image") from e


class FakeDetector:
    device = "fake"

    def __init__(self, balloons: list[RawBalloon]):
        self.balloons = balloons
        self.calls = 0

    def detect(self, image: bytes) -> Detection:
        w, h = image_size(image)
        self.calls += 1
        return Detection(width=w, height=h, balloons=list(self.balloons))


FAKE_BALLOON = RawBalloon(box=Box(x=100, y=100, w=200, h=400), vertical=True, lines=["死んでいる"])


FURIGANA_RATIO = 0.6


def drop_furigana(lines: list[str], coords: list, vertical: bool) -> list[str]:
    """Drop printed furigana that OCR returned as its own line.

    A line much thinner than the block's median line (width for vertical text, height for
    horizontal) is ruby, not dialogue. Without one quad per line, lines pass unchanged.
    """
    if len(lines) < 2 or len(coords) != len(lines):
        return lines
    thickness = _thickness(coords, vertical)
    limit = FURIGANA_RATIO * statistics.median(thickness)
    return [line for line, t in zip(lines, thickness, strict=True) if t >= limit]


WIDE_RATIO = 1.4  # a line this much thicker than the median also holds ruby
MAIN_COLUMN_RATIO = 1.1  # strip kept when re-reading a wide line
_RUBY_TAIL = re.compile(r"[぀-ヿ．。、…・!！?？.,\s]+")


def _thickness(coords: list, vertical: bool) -> list[float]:
    axis = 0 if vertical else 1
    return [max(p[axis] for p in q) - min(p[axis] for p in q) for q in coords]


def wide_lines(coords: list, vertical: bool) -> list[int]:
    """Vertical lines whose box also covers the ruby of the next column.

    OCR then reads the ruby as the end of the line (実はこうま for 実は + こうま over 紅魔).
    Horizontal text is left alone: ruby there sits above and has not shown up merged.
    """
    if not vertical or len(coords) < 2:
        return []
    thickness = _thickness(coords, vertical)
    median = statistics.median(thickness)
    return [i for i, t in enumerate(thickness) if t >= WIDE_RATIO * median]


def main_column_box(quad: list, median: float) -> tuple[int, int, int, int]:
    """The right strip of a vertical line, where its own column is (ruby sits to its left)."""
    xs = [p[0] for p in quad]
    ys = [p[1] for p in quad]
    right = math.floor(max(xs))
    return (
        math.floor(right - MAIN_COLUMN_RATIO * median),
        math.floor(min(ys)),
        right,
        math.floor(max(ys)),
    )


def keep_reocr(original: str, reocr: str) -> str:
    if reocr and original.startswith(reocr) and _RUBY_TAIL.fullmatch(original[len(reocr) :] or " "):
        return reocr
    return original


def pick_device() -> str:
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


class MokuroDetector:
    """comic-text-detector + manga-ocr through mokuro's MangaPageOcr.

    Importing mokuro reads XDG_CACHE_HOME / HF_HOME, so the server sets them first.
    """

    def __init__(self):
        from mokuro.manga_page_ocr import MangaPageOcr

        self.device = pick_device()
        self._ocr = MangaPageOcr()

    def detect(self, image: bytes) -> Detection:
        image_size(image)  # reject bad bytes with our own error before mokuro sees them
        result = self._ocr(io.BytesIO(image))
        page: Image.Image | None = None
        balloons = []
        for blk in result["blocks"]:
            if page is None and wide_lines(blk.get("lines_coords", []), bool(blk["vertical"])):
                page = Image.open(io.BytesIO(image)).convert("RGB")
            x1, y1, x2, y2 = (round(float(v)) for v in blk["box"])
            balloons.append(
                RawBalloon(
                    box=Box(x=x1, y=y1, w=x2 - x1, h=y2 - y1),
                    vertical=bool(blk["vertical"]),
                    lines=self._clean_lines(blk, page),
                )
            )
        return Detection(width=result["img_width"], height=result["img_height"], balloons=balloons)

    def _clean_lines(self, blk: dict, page: Image.Image | None) -> list[str]:
        """Re-read wide lines on their own column, then drop ruby-only lines."""
        lines = list(blk["lines"])
        coords = blk.get("lines_coords", [])
        vertical = bool(blk["vertical"])
        wide = wide_lines(coords, vertical)
        if wide and page is not None:
            median = statistics.median(_thickness(coords, vertical))
            for i in wide:
                crop = page.crop(main_column_box(coords[i], median))
                lines[i] = keep_reocr(lines[i], self._ocr.mocr(crop))
        return drop_furigana(lines, coords, vertical)
