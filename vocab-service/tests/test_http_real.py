"""Real models through the HTTP API. Run with: uv run pytest -m slow"""

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kumo_vocab import server
from kumo_vocab.engine import load_engine

pytestmark = pytest.mark.slow
FIX = Path(__file__).parent / "fixtures"


def test_http_analyze_three_fixture_pages(tmp_path):
    svc = server.build(tmp_path, loader=load_engine)  # models from the developer's default cache
    svc.load()
    assert svc.status.state == "ready"
    client = TestClient(svc.app, base_url="http://127.0.0.1:8766")
    pages = sorted(FIX.glob("page_*.png"))
    assert len(pages) == 3
    for p in pages:
        r = client.post("/pages/analyze", files={"image": (p.name, p.read_bytes(), "image/png")})
        assert r.status_code == 200 and r.json()["balloons"]
    for p in pages:
        t = time.perf_counter()
        r = client.post("/pages/analyze", files={"image": (p.name, p.read_bytes(), "image/png")})
        assert r.status_code == 200
        assert time.perf_counter() - t < 0.1
