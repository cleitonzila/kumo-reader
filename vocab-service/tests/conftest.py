import io
from collections.abc import Callable
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from kumo_vocab.app import create_app
from kumo_vocab.cache import PageCache
from kumo_vocab.config import VocabConfig
from kumo_vocab.detect import FakeDetector, RawBalloon
from kumo_vocab.dictionary import Dictionary
from kumo_vocab.engine import Engine
from kumo_vocab.gate import PriorityGate
from kumo_vocab.jlpt import JlptList
from kumo_vocab.models import Box
from kumo_vocab.names import NameStore
from kumo_vocab.prefetch import PrefetchQueue
from kumo_vocab.service import Pages, Status
from kumo_vocab.tokenize import Tokenizer


class StubTranslator:
    """Answers each text with `reply(text)`."""

    revision = "stub"

    def __init__(self, reply: Callable[[str], str]):
        self.reply = reply

    def translate(self, texts: list[str]) -> list[str]:
        return [self.reply(t) for t in texts]


def funi_furayo(text: str) -> str:
    """How PLaMo translated ふにふらよ, the name the tokenizer cuts into ふ + に + ふら."""
    return "Funi-furayo!" if text.startswith("ふにふら") else ""


def png_bytes(w: int = 160, h: int = 230, mode: str = "RGB", fmt: str = "PNG") -> bytes:
    buf = io.BytesIO()
    color = 255 if mode in ("L", "P") else (255,) * len(mode)
    Image.new(mode, (w, h), color).save(buf, fmt)
    return buf.getvalue()


def balloon(text: str, x: int = 10, y: int = 10) -> RawBalloon:
    return RawBalloon(box=Box(x=x, y=y, w=50, h=80), vertical=True, lines=[text])


@pytest.fixture(scope="session")
def tokenizer():
    return Tokenizer(VocabConfig().stoplist)


@pytest.fixture(scope="session")
def dictionary():
    return Dictionary()


@pytest.fixture(scope="session")
def jlpt(tmp_path_factory) -> JlptList:
    p: Path = tmp_path_factory.mktemp("jlpt") / "jlpt.tsv"
    p.write_text("死ぬ\tしぬ\tN5\n食べる\tたべる\tN5\n", encoding="utf-8")
    return JlptList.load(p)


@pytest.fixture
def make_engine(tokenizer, dictionary, jlpt):
    """An engine whose detector finds one balloon per item; a text becomes `balloon(text)`."""

    def _make(*items: str | RawBalloon, detector: FakeDetector | None = None) -> Engine:
        balloons = [balloon(i) if isinstance(i, str) else i for i in items]
        detector = detector or FakeDetector(balloons)
        return Engine(detector, tokenizer, dictionary, jlpt)

    return _make


@pytest.fixture
def fake_detector():
    return FakeDetector([balloon("死んでいる")])


@pytest.fixture
def fake_engine(make_engine, fake_detector):
    return make_engine(detector=fake_detector)


@pytest.fixture
def pages(tmp_path):
    names = NameStore(tmp_path / "names.db")
    return Pages(Status(), PageCache(tmp_path / "c.db"), PriorityGate(), names)


@pytest.fixture
def queue(pages):
    q = PrefetchQueue(pages)
    yield q
    q.stop()


@pytest.fixture
def client(pages, queue):
    return TestClient(create_app(pages, queue), base_url="http://127.0.0.1")
