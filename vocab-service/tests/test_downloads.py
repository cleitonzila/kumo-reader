import pytest
import requests

from kumo_vocab import downloads


def test_interrupted_download_leaves_no_model_and_no_marker(tmp_path):
    def broken_fetch(url, dest, timeout):
        dest.write_bytes(b"partial")
        raise requests.ConnectionError("connection reset")

    with pytest.raises(requests.ConnectionError):
        downloads.ensure_vocab_models(tmp_path, fetch=broken_fetch, snapshot=lambda: None)
    models = tmp_path / "models"
    assert not (models / "manga-ocr" / "comictextdetector.pt").exists()
    assert not list(models.rglob("*.part"))
    assert not downloads.vocab_models_present(tmp_path)


def test_ensure_vocab_models_writes_marker_and_is_idempotent(tmp_path):
    calls = []

    def fetch(url, dest, timeout):
        calls.append(url)
        dest.write_bytes(b"weights")

    downloads.ensure_vocab_models(tmp_path, fetch=fetch, snapshot=lambda: calls.append("hf"))
    assert (tmp_path / "models" / ".complete").is_file()
    assert (tmp_path / "models" / "manga-ocr" / "comictextdetector.pt").read_bytes() == b"weights"
    downloads.ensure_vocab_models(tmp_path, fetch=fetch, snapshot=lambda: calls.append("hf"))
    assert calls == [downloads.DETECTOR_URL, "hf"]


def test_ensure_translation_model_writes_marker_once(tmp_path):
    calls = []
    d = downloads.ensure_translation_model(tmp_path, snapshot=lambda dest: calls.append(dest))
    assert d == tmp_path / "models" / "plamo"
    assert (tmp_path / "models" / "translate.complete").is_file()
    downloads.ensure_translation_model(tmp_path, snapshot=lambda dest: calls.append(dest))
    assert len(calls) == 1


def test_failed_translation_download_leaves_no_marker(tmp_path):
    def offline(dest):
        raise requests.ConnectionError("offline")

    with pytest.raises(requests.ConnectionError):
        downloads.ensure_translation_model(tmp_path, snapshot=offline)
    assert not downloads.translation_model_present(tmp_path)


@pytest.mark.parametrize(
    ("platform_", "machine", "backend"),
    [("darwin", "arm64", "mlx"), ("linux", "x86_64", "torch"), ("darwin", "x86_64", "torch")],
)
def test_translation_backend_is_mlx_only_on_apple_silicon(monkeypatch, platform_, machine, backend):
    monkeypatch.setattr(downloads.sys, "platform", platform_)
    monkeypatch.setattr(downloads.platform, "machine", lambda: machine)
    assert downloads.translation_backend() == backend


def test_linux_downloads_the_pytorch_build(tmp_path, monkeypatch):
    import huggingface_hub

    seen = {}
    monkeypatch.setattr(downloads, "translation_backend", lambda: "torch")
    monkeypatch.setattr(
        huggingface_hub, "snapshot_download", lambda repo, **kw: seen.update(kw, repo=repo)
    )
    downloads.ensure_translation_model(tmp_path)
    assert (seen["repo"], seen["revision"]) == downloads.PLAMO_MODELS["torch"]
