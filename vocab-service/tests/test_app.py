import dataclasses
import hashlib

import pytest
from fastapi.testclient import TestClient

from kumo_vocab.app import create_app
from kumo_vocab.service import Status
from kumo_vocab.translate import FakeTranslator

from conftest import StubTranslator, funi_furayo, png_bytes


def ready(pages, engine):
    pages.status.set_ready(engine, device="fake")


def analyze(client, img, direction=None):
    data = {"direction": direction} if direction else {}
    return client.post("/pages/analyze", files={"image": ("p.png", img, "image/png")}, data=data)


def test_health_reports_state_and_service(pages, client, fake_engine):
    h = client.get("/health").json()
    assert h["status"] == "ok" and h["service"] == "kumo-vocab"
    assert h["state"] == "loading" and h["models_loaded"] is False
    ready(pages, fake_engine)
    h = client.get("/health").json()
    assert h["state"] == "ready" and h["models_loaded"] is True and h["device"] == "fake"


def test_analyze_returns_page_and_caches_it(pages, client, fake_engine):
    ready(pages, fake_engine)
    img = png_bytes()
    r1 = analyze(client, img)
    assert r1.status_code == 200
    body = r1.json()
    assert body["page_hash"] == hashlib.sha256(img).hexdigest()
    assert [w["lemma"] for w in body["words"]] == ["死ぬ", "で", "いる"]
    r2 = analyze(client, img)
    assert r2.json() == body
    assert fake_engine.detector.calls == 1
    assert client.get(f"/pages/{body['page_hash']}").json() == body


def test_get_unknown_page_is_404(client):
    r = client.get("/pages/" + "0" * 64)
    assert r.status_code == 404 and r.json()["error"] == "not_found"


def test_analyze_before_ready_is_503_models_not_ready(pages, client, fake_engine, queue):
    img = png_bytes()
    r = analyze(client, img)
    assert r.status_code == 503 and r.json()["error"] == "models_not_ready"
    # a page already in the cache is still served
    ready(pages, fake_engine)
    analyze(client, img)
    loading = dataclasses.replace(pages, status=Status())
    fresh = TestClient(create_app(loading, queue), base_url="http://127.0.0.1")
    assert analyze(fresh, img).status_code == 200


def test_analyze_invalid_image_is_400_and_service_survives(pages, client, fake_engine):
    ready(pages, fake_engine)
    r = analyze(client, b"garbage")
    assert r.status_code == 400 and r.json()["error"] == "invalid_image"
    assert analyze(client, png_bytes()).status_code == 200


def test_missing_image_field_is_invalid_image(pages, client, fake_engine):
    ready(pages, fake_engine)
    r = client.post("/pages/analyze", data={"direction": "rtl"})
    assert r.status_code == 400 and r.json()["error"] == "invalid_image"


def test_direction_is_validated_and_keys_the_cache(pages, client, fake_engine):
    ready(pages, fake_engine)
    assert analyze(client, png_bytes(), "sideways").status_code == 400
    analyze(client, png_bytes(), "ltr")
    h = hashlib.sha256(png_bytes()).hexdigest()
    assert client.get(f"/pages/{h}?direction=ltr").status_code == 200
    assert client.get(f"/pages/{h}").status_code == 404


def test_unexpected_analysis_error_is_json_500(pages, client, fake_engine):
    class Boom:
        device = "fake"

        def detect(self, image):
            raise RuntimeError("MPS backend out of memory")

    fake_engine.detector = Boom()
    ready(pages, fake_engine)
    c = TestClient(client.app, base_url="http://127.0.0.1", raise_server_exceptions=False)
    r = analyze(c, png_bytes())
    assert r.status_code == 500
    assert r.json()["error"] == "analysis_failed"
    assert c.get("/health").status_code == 200


# ---- translation ----


@pytest.fixture
def translator(pages, fake_engine):
    ready(pages, fake_engine)
    t = FakeTranslator()
    pages.status.set_translation_ready(t)
    return t


def translate_req(client, img):
    return client.post("/pages/translate", files={"image": ("p.png", img, "image/png")})


def test_translate_returns_one_text_per_balloon(client, translator):
    img = png_bytes()
    r = translate_req(client, img)
    assert r.status_code == 200
    assert r.json() == {
        "page_hash": hashlib.sha256(img).hexdigest(),
        "translations": {"b0": "EN: 死んでいる"},
        "names_added": False,
    }


def test_translate_is_cached(client, translator):
    translate_req(client, png_bytes())
    calls = translator.calls
    assert translate_req(client, png_bytes()).status_code == 200
    assert translator.calls == calls


def test_translate_page_without_text_skips_model(client, translator, fake_detector):
    fake_detector.balloons.clear()
    r = translate_req(client, png_bytes())
    assert r.json()["translations"] == {} and translator.calls == 0


def test_translate_not_ready_is_503(pages, client, fake_engine):
    ready(pages, fake_engine)
    r = translate_req(client, png_bytes())
    assert r.status_code == 503 and r.json()["error"] == "translation_not_ready"


def test_translate_before_models_is_503_models_not_ready(client):
    r = translate_req(client, png_bytes())
    assert r.status_code == 503 and r.json()["error"] == "models_not_ready"


def test_health_reports_translation_state(pages, client, translator):
    assert client.get("/health").json()["translation"] == {"state": "ready", "reason": None}
    pages.status.set_translation_unavailable("unsupported_platform")
    assert client.get("/health").json()["translation"] == {
        "state": "unavailable",
        "reason": "unsupported_platform",
    }


# ---- character names ----


@pytest.fixture
def funifura(pages, make_engine):
    engine = make_engine("ふにふらよ")
    ready(pages, engine)
    pages.status.set_translation_ready(StubTranslator(funi_furayo))
    return engine.detector


def first_surface(client, img):
    return client.get(f"/pages/{hashlib.sha256(img).hexdigest()}").json()["balloons"][0]["tokens"][
        0
    ]


def test_names_applied_to_cached_page(client, funifura):
    img = png_bytes()
    assert analyze(client, img).status_code == 200
    r = client.post("/names", data={"surface": "ふにふら"})
    assert r.status_code == 200 and r.json()["source"] == "user"
    tok = first_surface(client, img)
    assert (tok["surface"], tok["kind"], tok["source"]) == ("ふにふら", "name", "user")
    assert analyze(client, img).json()["balloons"][0]["tokens"][0]["surface"] == "ふにふら"
    assert client.post("/names/remove", data={"surface": "ふにふら"}).json() == {"removed": True}
    assert first_surface(client, img)["surface"] == "ふ"
    assert funifura.calls == 1, "names never cost a new OCR pass"


def test_translate_reports_names_added(client, funifura):
    img = png_bytes()
    assert translate_req(client, img).json()["names_added"] is True
    assert translate_req(client, img).json()["names_added"] is False
    tok = first_surface(client, img)
    assert (tok["surface"], tok["source"]) == ("ふにふら", "auto")


def test_rejected_name_is_not_detected_again(client, funifura):
    img = png_bytes()
    translate_req(client, img)
    assert client.post("/names/remove", data={"surface": "ふにふら"}).json() == {"removed": True}
    assert translate_req(client, img).json()["names_added"] is False
    assert first_surface(client, img)["surface"] == "ふ"


def test_cached_page_while_engine_not_ready_is_served_unchanged(pages, client, funifura, queue):
    img = png_bytes()
    analyze(client, img)
    pages.names.add_user("ふにふら")
    loading = dataclasses.replace(pages, status=Status())
    fresh = TestClient(create_app(loading, queue), base_url="http://127.0.0.1")
    r = fresh.get(f"/pages/{hashlib.sha256(img).hexdigest()}")
    assert r.status_code == 200 and r.json()["balloons"][0]["tokens"][0]["surface"] == "ふ"


def test_translate_does_not_take_dictionary_words_for_names(pages, client, make_engine):
    ready(pages, make_engine("中でもあまり"))
    pages.status.set_translation_ready(StubTranslator(lambda _: "Even in the Crimson Demon clan"))
    assert translate_req(client, png_bytes()).json()["names_added"] is False
    assert pages.names.active() == []
