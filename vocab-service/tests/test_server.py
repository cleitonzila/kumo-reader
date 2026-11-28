import os
import socket
import subprocess
import sys
import time

import httpx
import pytest
import requests
from fastapi.testclient import TestClient

from kumo_vocab import downloads, server

from conftest import png_bytes


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start(tmp_path, *extra):
    port = free_port()
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "kumo_vocab.server",
            "--data-dir",
            str(tmp_path),
            "--port",
            str(port),
            "--fake",
            *extra,
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    end = time.time() + 30
    while time.time() < end:
        try:
            if httpx.get(f"http://127.0.0.1:{port}/health", timeout=0.5).json()["state"] == "ready":
                return proc, port
        except httpx.HTTPError:
            time.sleep(0.1)
    proc.kill()
    pytest.fail(proc.stdout.read())


def test_server_binds_localhost_only(tmp_path):
    proc, port = start(tmp_path)
    try:
        h = httpx.get(f"http://127.0.0.1:{port}/health").json()
        assert h["service"] == "kumo-vocab" and h["device"] == "fake"
    finally:
        proc.terminate()
        out = proc.communicate(timeout=10)[0]
    assert f"http://127.0.0.1:{port}" in out
    assert "0.0.0.0" not in out


def test_server_exits_when_stdin_closes(tmp_path):
    proc, _ = start(tmp_path, "--exit-on-stdin-close")
    proc.stdin.close()
    assert proc.wait(timeout=5) == 0


def test_model_dirs_under_data_dir(tmp_path, monkeypatch):
    monkeypatch.delenv("XDG_CACHE_HOME", raising=False)
    monkeypatch.delenv("HF_HOME", raising=False)
    server.configure_env(tmp_path)
    assert os.environ["XDG_CACHE_HOME"] == str(tmp_path / "models")
    assert os.environ["HF_HOME"] == str(tmp_path / "models" / "hf")


def test_initial_state_depends_on_model_files(tmp_path):
    assert server.build(tmp_path, loader=lambda c: None).status.state == "downloading_models"
    # a half-filled model dir without the completion marker still counts as missing
    (tmp_path / "models" / "manga-ocr").mkdir(parents=True)
    (tmp_path / "models" / "manga-ocr" / "comictextdetector.pt").write_bytes(b"x")
    assert server.build(tmp_path, loader=lambda c: None).status.state == "downloading_models"
    _complete_models(tmp_path)
    assert server.build(tmp_path, loader=lambda c: None).status.state == "loading"


def test_offline_first_run_reports_unavailable(tmp_path):
    def offline(_config):
        raise requests.ConnectionError("Failed to resolve huggingface.co")

    svc = server.build(tmp_path, loader=offline)
    svc.load()
    client = TestClient(svc.app, base_url="http://127.0.0.1:8766")
    h = client.get("/health").json()
    assert h["state"] == "unavailable" and h["reason"] == "offline_first_run"
    r = client.post("/pages/analyze", files={"image": ("p.png", png_bytes(), "image/png")})
    assert r.status_code == 503 and r.json()["error"] == "models_not_ready"


def test_other_load_failure_is_model_error(tmp_path):
    def broken(_config):
        raise RuntimeError("weights are corrupt")

    svc = server.build(tmp_path, loader=broken)
    svc.load()
    assert (svc.status.state, svc.status.reason) == ("unavailable", "model_error")


def test_fake_mode_returns_fixed_balloon(tmp_path):
    svc = server.build(tmp_path, fake=True)
    svc.load()
    r = TestClient(svc.app, base_url="http://127.0.0.1:8766").post(
        "/pages/analyze", files={"image": ("p.png", png_bytes(), "image/png")}
    )
    assert [b["text"] for b in r.json()["balloons"]] == ["死んでいる"]


def _complete_models(data_dir):
    (data_dir / "models").mkdir(parents=True, exist_ok=True)
    (data_dir / "models" / ".complete").write_text("ok")


def test_offline_mode_once_models_are_complete(tmp_path, monkeypatch):
    for var in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(downloads, "translation_supported", lambda: False)
    server.configure_env(tmp_path)
    assert "HF_HUB_OFFLINE" not in os.environ
    _complete_models(tmp_path)
    server.configure_env(tmp_path)
    assert os.environ["HF_HUB_OFFLINE"] == "1" and os.environ["TRANSFORMERS_OFFLINE"] == "1"


def test_rejects_foreign_host_and_browser_origin(tmp_path):
    svc = server.build(tmp_path, fake=True)
    svc.load()
    ok = TestClient(svc.app, base_url="http://127.0.0.1:8766")
    assert ok.get("/health").status_code == 200
    assert TestClient(svc.app, base_url="http://localhost:8766").get("/health").status_code == 200
    rebinding = TestClient(svc.app, base_url="http://evil.example:8766")
    assert rebinding.get("/health").status_code == 400
    r = ok.post(
        "/pages/analyze",
        files={"image": ("p.png", png_bytes(), "image/png")},
        headers={"Origin": "https://evil.example"},
    )
    assert r.status_code == 403 and r.json()["error"] == "forbidden"


# ---- translation loading ----


def _vocab_ok(_config):
    from types import SimpleNamespace

    return SimpleNamespace(detector=SimpleNamespace(device="fake"))


def _raising(exc):
    def load(_config):
        raise exc

    return load


def test_offline_translation_download_leaves_vocab_ready(tmp_path):
    _complete_models(tmp_path)
    svc = server.build(
        tmp_path, loader=_vocab_ok, translate_loader=_raising(ConnectionError("offline"))
    )
    svc.load()
    assert svc.status.state == "ready"
    assert (svc.status.translation, svc.status.translation_reason) == (
        "unavailable",
        "offline_first_run",
    )


def test_translation_model_error(tmp_path):
    _complete_models(tmp_path)
    svc = server.build(tmp_path, loader=_vocab_ok, translate_loader=_raising(ValueError("bad")))
    svc.load()
    assert (svc.status.state, svc.status.translation_reason) == ("ready", "model_error")


def test_unsupported_platform_reason(tmp_path):
    from kumo_vocab.translate import UnsupportedPlatform

    _complete_models(tmp_path)
    svc = server.build(tmp_path, loader=_vocab_ok, translate_loader=_raising(UnsupportedPlatform()))
    svc.load()
    assert svc.status.translation_reason == "unsupported_platform"


def test_translation_ready_after_vocab(tmp_path):
    from kumo_vocab.translate import FakeTranslator

    _complete_models(tmp_path)
    t = FakeTranslator()
    svc = server.build(tmp_path, loader=_vocab_ok, translate_loader=lambda c: t)
    svc.load()
    assert svc.status.translation == "ready" and svc.status.ready_translator() is t


def test_vocab_failure_marks_translation_unavailable(tmp_path):
    svc = server.build(tmp_path, loader=_raising(ValueError("bad")), translate_loader=_vocab_ok)
    svc.load()
    assert (svc.status.translation, svc.status.translation_reason) == ("unavailable", "model_error")


def test_stays_online_until_translation_model_is_complete(tmp_path, monkeypatch):
    for var in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(downloads, "translation_supported", lambda: True)
    _complete_models(tmp_path)
    server.configure_env(tmp_path)
    assert "HF_HUB_OFFLINE" not in os.environ  # PLaMo still has to download
    (tmp_path / "models" / "translate.complete").write_text("ok")
    server.configure_env(tmp_path)
    assert os.environ["HF_HUB_OFFLINE"] == "1"


def test_fake_mode_translates(tmp_path):
    svc = server.build(tmp_path, fake=True)
    svc.load()
    assert svc.status.translation == "ready"
