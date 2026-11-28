import hashlib
import threading
import time

import pytest
from fastapi.testclient import TestClient

from kumo_vocab import server
from kumo_vocab.detect import FakeDetector, image_size
from kumo_vocab.translate import FakeTranslator

from conftest import StubTranslator, balloon, funi_furayo, png_bytes


class GatedDetector(FakeDetector):
    """Blocks inside detect() until `go` is set; records widths in call order."""

    def __init__(self):
        super().__init__([balloon("食べた")])
        self.go = threading.Event()
        self.entered = threading.Event()
        self.order: list[int] = []
        self._lock = threading.Lock()

    def detect(self, image):
        w, _ = image_size(image)
        with self._lock:
            self.order.append(w)
        self.entered.set()
        self.go.wait(5)
        return super().detect(image)


@pytest.fixture
def det(pages, queue, make_engine):
    d = GatedDetector()
    pages.status.set_ready(make_engine(detector=d), "fake")
    queue.start()
    yield d
    d.go.set()


def img(w):
    return png_bytes(w, 50)


def h(b):
    return hashlib.sha256(b).hexdigest()


def post_prefetch(client, images, direction="rtl"):
    files = [("images", (f"{i}.png", b, "image/png")) for i, b in enumerate(images)]
    return client.post("/pages/prefetch", files=files, data={"direction": direction})


def wait_for(pred, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        if pred():
            return True
        time.sleep(0.01)
    return False


def test_prefetch_returns_202_and_processes_in_background(client, det):
    det.go.set()
    r = post_prefetch(client, [img(101), img(102)])
    assert r.status_code == 202 and r.json() == {"queued": 2}
    assert wait_for(lambda: client.get(f"/pages/{h(img(102))}").status_code == 200)


def test_prefetch_skips_cached_and_duplicates(client, det):
    det.go.set()
    post_prefetch(client, [img(101)])
    assert wait_for(lambda: client.get(f"/pages/{h(img(101))}").status_code == 200)
    det.go.clear()
    r = post_prefetch(client, [img(101), img(102), img(102), img(103)])
    assert r.json() == {"queued": 2}


def test_delete_clears_pending_jobs(pages, client, det):
    post_prefetch(client, [img(101), img(102), img(103)])
    assert det.entered.wait(5)  # 101 is running
    r = client.delete("/pages/prefetch")
    assert r.json() == {"cleared": 2}
    det.go.set()
    assert wait_for(lambda: pages.cache.get(h(img(101)), "rtl") is not None)
    time.sleep(0.2)
    assert pages.cache.get(h(img(102)), "rtl") is None
    assert pages.cache.get(h(img(103)), "rtl") is None


def test_sync_analyze_overtakes_queue(client, det):
    post_prefetch(client, [img(101), img(102), img(103)])
    assert det.entered.wait(5)
    done = []
    t = threading.Thread(
        target=lambda: done.append(
            client.post("/pages/analyze", files={"image": ("p.png", img(200), "image/png")})
        )
    )
    t.start()
    time.sleep(0.2)
    det.go.set()
    t.join(5)
    assert done[0].status_code == 200
    assert wait_for(lambda: len(det.order) == 4)
    assert det.order == [101, 200, 102, 103]


def test_sync_analyze_cuts_in_between_prefetch_analysis_and_translation(pages, client, det):
    pages.status.set_translation_ready(StubTranslator(lambda t: det.order.append("en") or "en"))
    post_prefetch(client, [img(101)])
    assert det.entered.wait(5)
    t = threading.Thread(
        target=lambda: client.post(
            "/pages/analyze", files={"image": ("p.png", img(200), "image/png")}
        )
    )
    t.start()
    time.sleep(0.2)
    det.go.set()
    t.join(5)
    assert wait_for(lambda: len(det.order) == 3)
    assert det.order == [101, 200, "en"]


def test_concurrent_analyze_and_prefetch_same_page(client, det):
    page = img(150)
    post_prefetch(client, [page])
    assert det.entered.wait(5)
    out = []
    t = threading.Thread(
        target=lambda: out.append(
            client.post("/pages/analyze", files={"image": ("p.png", page, "image/png")})
        )
    )
    t.start()
    time.sleep(0.1)
    det.go.set()
    t.join(5)
    assert out[0].status_code == 200
    assert det.order == [150], "the page must be analyzed once"
    assert out[0].json() == client.get(f"/pages/{h(page)}").json()


def test_invalid_image_in_prefetch_is_dropped(client, det):
    det.go.set()
    files = [
        ("images", ("bad.png", b"garbage", "image/png")),
        ("images", ("ok.png", img(120), "image/png")),
    ]
    assert client.post("/pages/prefetch", files=files).status_code == 202
    assert wait_for(lambda: client.get(f"/pages/{h(img(120))}").status_code == 200)


def test_jobs_submitted_while_loading_run_once_ready(tmp_path):
    svc = server.build(tmp_path, fake=True)
    client = TestClient(svc.app, base_url="http://127.0.0.1")
    try:
        assert post_prefetch(client, [img(101)]).json() == {"queued": 1}
        svc.load()
        assert wait_for(lambda: client.get(f"/pages/{h(img(101))}").status_code == 200)
    finally:
        svc.queue.stop()


def test_prefetch_translates_after_analysis_when_translator_ready(pages, client, det):
    det.go.set()
    pages.status.set_translation_ready(FakeTranslator())
    post_prefetch(client, [img(103)])
    assert wait_for(lambda: pages.cache.get_translation(h(img(103)), "rtl", "fake") is not None)
    assert pages.cache.get_translation(h(img(103)), "rtl", "fake") == {"b0": "EN: 食べた"}


def test_prefetch_detects_names(pages, queue, make_engine):
    pages.status.set_ready(make_engine("ふにふらよ"), "fake")
    pages.status.set_translation_ready(StubTranslator(funi_furayo))
    queue.start()
    queue.submit([img(130)], "rtl")
    assert wait_for(lambda: [n.surface for n in pages.names.active()] == ["ふにふら"])
    assert pages.names.active()[0].source == "auto"
