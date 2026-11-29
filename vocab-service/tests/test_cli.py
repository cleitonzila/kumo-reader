import json
import subprocess
import sys
from pathlib import Path

FIX = Path(__file__).parent / "fixtures"


def run(*args):
    return subprocess.run(
        [sys.executable, "-m", "kumo_vocab.cli", *args],
        capture_output=True,
        encoding="utf-8",  # what the CLI writes; the platform default is a legacy code page on Windows
        timeout=120,
    )


def test_cli_prints_page_json():
    p = run(str(FIX / "page_01.png"), "--fake")
    assert p.returncode == 0, p.stderr
    out = json.loads(p.stdout)
    assert len(out["page_hash"]) == 64
    assert out["width"] == 1600 and out["height"] == 2300


def test_cli_invalid_image_exit_code(tmp_path):
    bad = tmp_path / "bad.png"
    bad.write_bytes(b"nope")
    p = run(str(bad), "--fake")
    assert p.returncode == 2
    assert json.loads(p.stderr.strip().splitlines()[-1])["error"] == "invalid_image"
