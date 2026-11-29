"""kumo-vocab --data-dir DIR [--port N] [--exit-on-stdin-close] [--fake]

Binds 127.0.0.1 only. Answers /health at once and loads the models in the background.
"""

import argparse
import logging
import os
import socket
import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from .app import create_app
from .cache import PageCache
from .config import VocabConfig
from .downloads import (
    all_models_present,
    ensure_vocab_models,
    translation_model_present,
    vocab_models_present,
)
from .gate import PriorityGate
from .names import NameStore
from .prefetch import PrefetchQueue
from .service import Pages, Status

log = logging.getLogger("kumo_vocab")
_NETWORK_HINTS = ("Connection", "Timeout", "LocalEntryNotFound", "OfflineMode", "NameResolution")


def configure_env(data_dir: Path) -> None:
    """Keep every model download under the data dir; go offline once the models are complete.

    Must run before huggingface_hub / transformers / mokuro are imported.
    """
    models = data_dir / "models"
    os.environ["XDG_CACHE_HOME"] = str(models)
    os.environ["HF_HOME"] = str(models / "hf")
    # Plain HTTP downloads instead of hf_xet: on Windows, after an hf_xet download, the loader
    # thread's next native-library import (numpy, scipy) never returned.
    os.environ["HF_HUB_DISABLE_XET"] = "1"
    # Going offline with the vocabulary models alone would stop the translation model from ever
    # downloading.
    if all_models_present(data_dir):
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"


def is_network_error(e: BaseException | None) -> bool:
    while e is not None:
        if isinstance(e, (ConnectionError, TimeoutError, socket.gaierror)):
            return True
        if any(h in type(e).__name__ for h in _NETWORK_HINTS):
            return True
        e = e.__cause__ or e.__context__
    return False


def _fake_loader(config: VocabConfig):
    from .detect import FAKE_BALLOON, FakeDetector
    from .engine import load_engine

    return load_engine(config, FakeDetector([FAKE_BALLOON]))


def _real_loader(data_dir: Path) -> Callable:
    def load(config: VocabConfig):
        from .engine import load_engine

        ensure_vocab_models(data_dir)
        return load_engine(config)

    return load


@dataclass
class Service:
    data_dir: Path
    config: VocabConfig
    status: Status
    queue: PrefetchQueue
    loader: Callable
    translate_loader: Callable
    app: object

    def load(self) -> None:
        """The vocabulary first, then translation, whose failure leaves the vocabulary ready."""
        missing = not vocab_models_present(self.data_dir)
        engine, reason = self._load("model", self.loader, missing)
        if engine is None:
            self.status.set_unavailable(reason)
            self.status.set_translation_unavailable(reason)
            return
        log.info("models ready on %s", engine.detector.device)
        self.status.set_ready(engine, engine.detector.device)
        self.queue.start()
        missing = not translation_model_present(self.data_dir)
        translator, reason = self._load("translation", self.translate_loader, missing)
        if translator is None:
            self.status.set_translation_unavailable(reason)
            return
        log.info("translation ready")
        self.status.set_translation_ready(translator)

    def _load(self, what: str, loader: Callable, missing: bool):
        """(what the loader returns, None), or (None, the reason /health reports)."""
        try:
            return loader(self.config), None
        except Exception as e:  # noqa: BLE001 - every failure becomes a reported state
            reason = "offline_first_run" if missing and is_network_error(e) else "model_error"
            log.error("%s loading failed (%s): %s", what, reason, e)
            return None, reason


def build(
    data_dir: Path,
    fake: bool = False,
    loader: Callable | None = None,
    translate_loader: Callable | None = None,
) -> Service:
    from .translate import FakeTranslator, load_translator

    config = VocabConfig.load(data_dir / "vocab-config.json")
    if fake:
        state, loader = "loading", _fake_loader
        translate_loader = lambda _config: FakeTranslator()  # noqa: E731
    else:
        state = "loading" if vocab_models_present(data_dir) else "downloading_models"
        loader = loader or _real_loader(data_dir)
        translate_loader = translate_loader or (lambda _config: load_translator(data_dir))
    status = Status(state)
    pages = Pages(
        status,
        PageCache(data_dir / "vocab-cache.db"),
        PriorityGate(),
        NameStore(data_dir / "names.db"),
    )
    queue = PrefetchQueue(pages)
    app = create_app(pages, queue)
    return Service(data_dir, config, status, queue, loader, translate_loader, app)


def _detach_stdin() -> int:
    """Moves the app's pipe off fd 0 and returns it; fd 0 becomes the null device.

    On Windows a thread blocked reading a pipe blocks every other call on that pipe, and each
    native library that loads (numpy, scipy, ...) queries the process's standard input while it
    initializes: with the watcher reading stdin itself, the model loading never returned.
    """
    pipe = os.dup(0)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)
    if sys.platform == "win32":
        import ctypes
        import msvcrt

        STD_INPUT_HANDLE = -10
        ctypes.windll.kernel32.SetStdHandle(STD_INPUT_HANDLE, msvcrt.get_osfhandle(0))
    return pipe


def main(argv: list[str] | None = None) -> int:
    # Windows pipes and consoles default to a legacy code page that cannot encode Japanese;
    # the app reads the service's output as UTF-8.
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(prog="kumo-vocab")
    ap.add_argument("--data-dir", type=Path, required=True)
    ap.add_argument("--port", type=int)
    ap.add_argument("--exit-on-stdin-close", action="store_true")
    ap.add_argument("--fake", action="store_true", help="no models: one fixed balloon per page")
    args = ap.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    data_dir = args.data_dir.resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    configure_env(data_dir)
    import uvicorn

    svc = build(data_dir, fake=args.fake)
    port = args.port or svc.config.service_port
    server = uvicorn.Server(uvicorn.Config(svc.app, host="127.0.0.1", port=port, log_level="info"))

    if args.exit_on_stdin_close:
        pipe = _detach_stdin()

        def watch_stdin() -> None:
            with os.fdopen(pipe, "rb") as f:
                f.read()
            log.info("stdin closed; shutting down")
            server.should_exit = True
            # uvicorn first waits for open connections and running requests; the service must
            # not outlive the app, so it exits regardless after 5 s.
            timer = threading.Timer(5, lambda: os._exit(0))
            timer.daemon = True
            timer.start()

        threading.Thread(target=watch_stdin, name="kumo-stdin", daemon=True).start()

    threading.Thread(target=svc.load, name="kumo-loader", daemon=True).start()
    server.run()
    svc.queue.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
