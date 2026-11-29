"""The service as the app runs it: its own process, real downloads, real models, HTTP.

Downloads every model into KUMO_SERVICE_DATA_DIR on the first run (about 2.3 GB off Apple Silicon).
Run with: KUMO_SERVICE_DATA_DIR=<dir> uv run pytest -m slow tests/test_service_real.py
"""

import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest
import requests

pytestmark = pytest.mark.slow
DATA_DIR = os.environ.get("KUMO_SERVICE_DATA_DIR")
FIX = Path(__file__).parent / "fixtures"
READY_TIMEOUT = 20 * 60  # first run: downloads, then model loading


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _stacks(pid: int) -> str:
    """Where a stuck service is, when py-spy is installed (CI runs this test with it)."""
    spy = shutil.which("py-spy")
    if not spy:
        return "(py-spy not installed)"
    r = subprocess.run([spy, "dump", "--pid", str(pid)], capture_output=True, text=True)
    return r.stdout + r.stderr


def _health(base: str) -> dict:
    try:
        return requests.get(f"{base}/health", timeout=5).json()
    except requests.RequestException:
        return {}


@pytest.mark.skipif(not DATA_DIR, reason="KUMO_SERVICE_DATA_DIR not set")
def test_service_reads_and_translates_a_page_then_exits_with_stdin():
    port = _free_port()
    base = f"http://127.0.0.1:{port}"
    args = ["--data-dir", DATA_DIR, "--port", str(port), "--exit-on-stdin-close"]
    proc = subprocess.Popen(
        [sys.executable, "-m", "kumo_vocab.server", *args], stdin=subprocess.PIPE
    )
    try:
        end = time.monotonic() + READY_TIMEOUT
        h = {}
        while time.monotonic() < end and proc.poll() is None:
            h = _health(base)
            if (
                h.get("state") in ("ready", "unavailable")
                and h["translation"]["state"] != "loading"
            ):
                break
            time.sleep(5)
        if h.get("state") != "ready" and proc.poll() is None:
            print(_stacks(proc.pid))
        assert h.get("state") == "ready", h
        assert h["translation"]["state"] == "ready", h

        page = (FIX / "page_01.png").read_bytes()
        files = {"image": ("page_01.png", page, "image/png")}
        r = requests.post(f"{base}/pages/analyze", files=files, timeout=300)
        assert r.status_code == 200, r.text
        balloons = r.json()["balloons"]
        assert balloons and r.json()["words"]

        r = requests.post(f"{base}/pages/translate", files=files, timeout=600)
        assert r.status_code == 200, r.text
        translations = r.json()["translations"]
        assert set(translations) == {b["id"] for b in balloons if b["text"].strip()}
        assert all(t.isascii() and t.strip() for t in translations.values()), translations
        print(f"[service] {h['device']}: {translations}")

        proc.stdin.close()  # what the app does when it quits
        assert proc.wait(timeout=15) == 0
    finally:
        if proc.poll() is None:
            proc.kill()
