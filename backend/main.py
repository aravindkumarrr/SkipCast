from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import db
from .detection.pipeline import shutdown
from .routes import router
from .routes import analysis, library, llm, queue, settings, videos

LOCAL_ORIGINS = {f"http://{host}:{port}" for host in ("127.0.0.1", "localhost") for port in (8000, 5173)}


@asynccontextmanager
async def lifespan(app):
    db.initialize()
    yield
    await shutdown()


app = FastAPI(title="SkipCast", version="1.0.0", lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])


@app.middleware("http")
async def protect_local_store(request: Request, call_next):
    origin = request.headers.get("origin")
    remote_origin = origin and origin not in LOCAL_ORIGINS
    cross_site = request.headers.get("sec-fetch-site") == "cross-site"
    if request.url.path.startswith("/api/") and (remote_origin or cross_site):
        return JSONResponse({"detail": "Open SkipCast directly on localhost."}, status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    return JSONResponse({"detail": "Check the submitted fields and try again."}, status_code=422)


@app.get("/api/health")
def health():
    return {"ok": True}


app.include_router(router)
dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
