"""Every model the service downloads into <data dir>/models.

Each model has a marker file, written only after its download completed, so a half-filled model
dir counts as missing. huggingface_hub resumes partial files and only publishes complete ones.
"""

import os
import platform
import sys
from collections.abc import Callable
from pathlib import Path

DETECTOR_URL = (
    "https://github.com/zyddnys/manga-image-translator/releases/download/beta-0.2.1/"
    "comictextdetector.pt"
)
OCR_MODEL = "kha-white/manga-ocr-base"
# PLaMo ships its own model code (`trust_remote_code`), so revisions are pinned: the code that
# runs is the code that was reviewed. One build per backend: (repo, revision).
PLAMO_MODELS = {
    "mlx": ("pfnet/plamo-3-translate-0.8b-MLX-4bit", "1e4243070fec9e40810240f894b60a86c792fc10"),
    "torch": ("pfnet/plamo-3-translate-0.8b", "c5a33c561bc6a4fbac38c3460bbb384e15c0b231"),
}
VOCAB_MARKER = ".complete"
TRANSLATE_MARKER = "translate.complete"
DOWNLOAD_TIMEOUT = (10, 60)  # connect, read (seconds without data)


def translation_backend() -> str:
    """MLX on Apple Silicon, PyTorch on the CPU everywhere else."""
    return "mlx" if sys.platform == "darwin" and platform.machine() == "arm64" else "torch"


def _present(data_dir: Path, marker: str) -> bool:
    return (data_dir / "models" / marker).is_file()


def _mark(data_dir: Path, marker: str) -> None:
    (data_dir / "models" / marker).write_text("ok\n", encoding="utf-8")


def vocab_models_present(data_dir: Path) -> bool:
    return _present(data_dir, VOCAB_MARKER)


def translation_model_present(data_dir: Path) -> bool:
    return _present(data_dir, TRANSLATE_MARKER)


def all_models_present(data_dir: Path) -> bool:
    return vocab_models_present(data_dir) and translation_model_present(data_dir)


def _http_fetch(url: str, dest: Path, timeout: tuple[int, int]) -> None:
    import requests

    with requests.get(url, stream=True, timeout=timeout) as r:
        r.raise_for_status()
        with dest.open("wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)


def _ocr_snapshot() -> None:
    from huggingface_hub import snapshot_download

    snapshot_download(OCR_MODEL, etag_timeout=DOWNLOAD_TIMEOUT[1])


def _plamo_snapshot(dest: Path) -> None:
    from huggingface_hub import snapshot_download

    repo, revision = PLAMO_MODELS[translation_backend()]
    snapshot_download(
        repo,
        revision=revision,
        local_dir=dest,
        ignore_patterns=["figures/*"],
        etag_timeout=DOWNLOAD_TIMEOUT[1],
    )


def ensure_vocab_models(
    data_dir: Path, fetch: Callable = _http_fetch, snapshot: Callable = _ocr_snapshot
) -> None:
    """The text detector weights and the OCR model, for mokuro."""
    if vocab_models_present(data_dir):
        return
    detector = data_dir / "models" / "manga-ocr" / "comictextdetector.pt"
    detector.parent.mkdir(parents=True, exist_ok=True)
    part = detector.with_name(detector.name + ".part")
    try:
        fetch(DETECTOR_URL, part, DOWNLOAD_TIMEOUT)
        os.replace(part, detector)
    finally:
        part.unlink(missing_ok=True)
    snapshot()
    _mark(data_dir, VOCAB_MARKER)


def ensure_translation_model(
    data_dir: Path, snapshot: Callable[[Path], None] = _plamo_snapshot
) -> Path:
    """The pinned PLaMo build for this machine's backend; returns its dir."""
    dest = data_dir / "models" / "plamo"
    if not translation_model_present(data_dir):
        dest.mkdir(parents=True, exist_ok=True)
        snapshot(dest)
        _mark(data_dir, TRANSLATE_MARKER)
    return dest
