"""The real PyTorch PLaMo build. Run with: KUMO_PLAMO_TORCH_DIR=<model dir> uv run pytest -m slow"""

import os
import time
from pathlib import Path

import pytest

pytestmark = pytest.mark.slow
MODEL_DIR = os.environ.get("KUMO_PLAMO_TORCH_DIR")


@pytest.mark.skipif(not MODEL_DIR, reason="KUMO_PLAMO_TORCH_DIR not set")
def test_torch_build_translates_a_page():
    from kumo_vocab.translate import TorchPlamoTranslator

    t = TorchPlamoTranslator(Path(MODEL_DIR))
    start = time.perf_counter()
    out = t.translate(["おい、カズマ！", "めぐみんはどこに行ったの？", "ドカーン！"])
    print(f"[perf] torch translation {(time.perf_counter() - start) / 3:.2f}s/balloon: {out}")
    assert out[0] == "Hey, Kazuma!"
    assert "Megumin" in out[1]
    assert out[2] == "Boom!"
