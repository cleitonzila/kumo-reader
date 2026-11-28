"""Real models on the synthetic fixture pages. Run with: uv run pytest -m slow"""

import json
import os
import statistics
import time
from pathlib import Path

import pytest

from kumo_vocab.config import VocabConfig
from kumo_vocab.engine import load_engine
from kumo_vocab.pipeline import analyze_page

pytestmark = pytest.mark.slow
FIX = Path(__file__).parent / "fixtures"
EXPECTED = json.loads((FIX / "expected.json").read_text(encoding="utf-8"))


def cer(ref: str, hyp: str) -> float:
    prev = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        cur = [i]
        for j, h in enumerate(hyp, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r != h)))
        prev = cur
    return prev[-1] / max(len(ref), 1)


@pytest.fixture(scope="module")
def engine():
    return load_engine(VocabConfig())


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_fixture_pages_detected_and_read(engine, name):
    exp = EXPECTED[name]
    result = analyze_page((FIX / name).read_bytes(), engine)
    texts = [b.text for b in result.balloons]
    assert len(texts) == len(exp["balloons"]), texts
    for ref in exp["balloons"]:
        best = min(cer(ref, t) for t in texts)
        assert best <= 0.05, (ref, texts)
    for ruby in exp["furigana"]:
        assert not any(ruby in t for t in texts), (ruby, texts)
    lemmas = {w.lemma for w in result.words}
    missing = set(exp["lemmas"]) - lemmas
    assert not missing, (missing, lemmas)


def test_page_analysis_time(engine):
    image = (FIX / "page_01.png").read_bytes()
    analyze_page(image, engine)  # warm-up
    times = []
    for _ in range(3):
        t = time.perf_counter()
        analyze_page(image, engine)
        times.append(time.perf_counter() - t)
    median = statistics.median(times)
    device = engine.detector.device
    print(
        f"[perf] device={device} page analysis median {median:.2f}s ({[round(x, 2) for x in times]})"
    )
    if os.environ.get("KUMO_PERF_ASSERT") == "1":
        assert median < (15 if device == "cpu" else 3)
