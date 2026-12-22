"""HTTP for the web UI: thin endpoints over Journal, plus the built page.

Local only. `diary web` binds to 127.0.0.1, and two checks keep other websites open in the same
browser out: unknown Host headers are refused, and POSTs must be JSON (which a cross-site form
can't send without a CORS preflight, and there is no CORS here).
"""

import json
import mimetypes
from collections.abc import Iterator
from datetime import date
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from diary_agent.api.journal import BadRequest, Busy, Journal
from diary_agent.core.config import settings

# Windows can map .js to text/plain in the registry, and browsers refuse such module scripts.
mimetypes.add_type("text/javascript", ".js")

CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'"


class MessageIn(BaseModel):
    text: str = Field(max_length=20_000)


class ConfirmIn(BaseModel):
    answers: list[bool]


def _ndjson(events: Iterator[dict]) -> StreamingResponse:
    return StreamingResponse((json.dumps(e) + "\n" for e in events), media_type="application/x-ndjson")


def create_app(journal: Journal, dist: Path | None) -> FastAPI:
    app = FastAPI(title="diary", docs_url=None, redoc_url=None, openapi_url=None)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.method == "POST" and not request.headers.get("content-type", "").startswith("application/json"):
            return JSONResponse({"detail": "Send JSON."}, status_code=415)
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = CSP
        return response

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.exception_handler(BadRequest)
    async def bad_request(_, exc):
        return JSONResponse({"detail": str(exc)}, status_code=400)

    @app.exception_handler(Busy)
    async def busy(_, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.get("/api/calendar")
    def calendar(month: str):
        try:
            first = date.fromisoformat(f"{month}-01")
        except ValueError:
            raise BadRequest("month must look like 2026-12.") from None
        return journal.calendar(first.year, first.month)

    @app.get("/api/days/{day}")
    def day_view(day: date):
        return journal.day_view(day)

    @app.post("/api/days/{day}/messages")
    def send(day: date, body: MessageIn):
        return _ndjson(journal.start(day, "message", body.text))

    @app.post("/api/days/{day}/save")
    def save(day: date):
        return _ndjson(journal.start(day, "save"))

    @app.post("/api/days/{day}/confirm")
    def confirm(day: date, body: ConfirmIn):
        return _ndjson(journal.start(day, "confirm", body.answers))

    @app.post("/api/days/{day}/retry")
    def retry(day: date):
        return _ndjson(journal.start(day, "retry"))

    @app.get("/api/people")
    def people():
        return journal.people()

    @app.get("/api/entries")
    def entries():
        return journal.entries()

    @app.get("/api/about")
    def about():
        return {"model": journal.ctx.model_name, "data_dir": str(settings.data_dir.resolve())}

    if dist is not None:
        app.mount("/", StaticFiles(directory=dist, html=True))
    return app
