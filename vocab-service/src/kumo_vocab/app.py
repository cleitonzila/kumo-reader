"""HTTP API of the vocab-service."""

import logging
from typing import Any, get_args

from fastapi import FastAPI, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .detect import InvalidImage
from .models import Direction
from .prefetch import PrefetchQueue
from .service import NotReady, Pages

DIRECTIONS = get_args(Direction)
LOCAL_HOSTS = ("127.0.0.1", "localhost")
log = logging.getLogger("kumo_vocab")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def _check_direction(direction: str) -> str:
    if direction not in DIRECTIONS:
        raise ApiError(400, "invalid_request", f"direction must be one of {DIRECTIONS}")
    return direction


async def _direction(request: Request) -> str:
    return _check_direction(str((await request.form()).get("direction") or "rtl"))


def create_app(
    pages: Pages, prefetch: PrefetchQueue, allowed_hosts: tuple[str, ...] = LOCAL_HOSTS
) -> FastAPI:
    """`allowed_hosts` guards against DNS rebinding."""
    app = FastAPI(title="kumo-vocab")
    status = pages.status

    @app.middleware("http")
    async def _local_callers_only(request: Request, call_next):
        # Browsers send Origin on cross-site requests; the app's Rust client never does.
        if "origin" in request.headers:
            return JSONResponse(
                {"error": "forbidden", "message": "browser requests are not accepted"}, 403
            )
        host = request.headers.get("host", "").rsplit(":", 1)[0]
        if host not in allowed_hosts:
            return JSONResponse({"error": "invalid_request", "message": "unexpected Host"}, 400)
        return await call_next(request)

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, e: Exception) -> JSONResponse:
        log.exception("unexpected error", exc_info=e)
        return JSONResponse(
            {"error": "analysis_failed", "message": str(e) or type(e).__name__}, 500
        )

    @app.exception_handler(ApiError)
    async def _api_error(_: Request, e: ApiError) -> JSONResponse:
        return JSONResponse({"error": e.code, "message": e.message}, status_code=e.status)

    @app.exception_handler(NotReady)
    async def _not_ready(_: Request, e: NotReady) -> JSONResponse:
        return JSONResponse({"error": e.code, "message": e.message}, status_code=503)

    @app.exception_handler(InvalidImage)
    async def _invalid_image(_: Request, e: InvalidImage) -> JSONResponse:
        return JSONResponse({"error": "invalid_image", "message": str(e)}, 400)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError) -> JSONResponse:
        return JSONResponse({"error": "invalid_image", "message": str(e.errors()[:1])}, 400)

    @app.get("/health")
    def health() -> dict[str, Any]:
        body: dict[str, Any] = {
            "status": "ok",
            "service": "kumo-vocab",
            "state": status.state,
            "device": status.device,
            "models_loaded": status.state == "ready",
            "translation": {"state": status.translation, "reason": status.translation_reason},
        }
        if status.reason:
            body["reason"] = status.reason
        return body

    @app.post("/pages/analyze")
    async def analyze(image: UploadFile, request: Request) -> dict[str, Any]:
        direction = await _direction(request)
        data = await image.read()
        return await run_in_threadpool(lambda: pages.serve(pages.analyze(data, direction)))

    @app.post("/pages/translate")
    async def translate_page(image: UploadFile, request: Request) -> dict[str, Any]:
        direction = await _direction(request)
        data = await image.read()
        return await run_in_threadpool(pages.translate, data, direction)

    @app.get("/pages/{page_hash}")
    def get_page(page_hash: str, direction: str = "rtl") -> dict[str, Any]:
        result = pages.cache.get(page_hash, _check_direction(direction))
        if result is None:
            raise ApiError(404, "not_found", "page not analyzed yet")
        return pages.serve(result)

    @app.post("/names")
    async def add_name(request: Request) -> dict[str, Any]:
        name = pages.names.add_user(await _surface(request))
        return {"surface": name.surface, "gloss": name.gloss, "source": name.source}

    @app.post("/names/remove")
    async def remove_name(request: Request) -> dict[str, bool]:
        return {"removed": pages.names.remove(await _surface(request))}

    async def _surface(request: Request) -> str:
        surface = str((await request.form()).get("surface") or "").strip()
        if not surface:
            raise ApiError(400, "invalid_request", "surface is required")
        return surface

    @app.post("/pages/prefetch", status_code=202)
    async def prefetch_pages(images: list[UploadFile], request: Request) -> dict[str, int]:
        direction = await _direction(request)
        datas = [await f.read() for f in images]
        return {"queued": prefetch.submit(datas, direction)}

    @app.delete("/pages/prefetch")
    def clear_prefetch() -> dict[str, int]:
        return {"cleared": prefetch.clear()}

    return app
