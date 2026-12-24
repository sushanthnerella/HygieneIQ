from __future__ import annotations

import hmac
import logging
import os
import threading
from contextlib import asynccontextmanager

import cv2
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, Field

from . import faces
from .runner import Manager, data_url
from .sources import DEMO, Source, SourceError
from .suitability import report

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
manager: Manager | None = None


@asynccontextmanager
async def life(_: FastAPI):
    global manager
    manager = Manager()
    if os.environ.get("VISION_WORKERS", "1") == "1":
        threading.Thread(target=manager.run, daemon=True).start()
    yield
    manager.stop.set()


def secret(x_vision_secret: str = Header(default="")) -> None:
    want = os.environ.get("VISION_SHARED_SECRET", "")
    if not want or not hmac.compare_digest(x_vision_secret, want):
        raise HTTPException(401, "Bad vision secret")


app = FastAPI(title="HygieneIQ vision", lifespan=life, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict:
    return {"ok": True, "cameras": len(manager.running) if manager else 0}


class Probe(BaseModel):
    type: str = Field(pattern="^(rtsp|http|file|demo)$")
    source: str = Field(max_length=500)
    role: str = Field(pattern="^(dining|kitchen|wash)$")
    scope: str = ""
    polygons: dict[str, list[list[float]]] = {}


@app.post("/probe", dependencies=[Depends(secret)])
def probe(b: Probe) -> dict:
    """Grabs one picture and says what this camera is good for."""
    src = None
    try:
        # This picture becomes the camera's idea of a clean table, so the demo always gives its tidy, empty room.
        src = Source(b.type, b.source, "" if b.type == "demo" else b.scope)
        frame = src.wait_first()
    except SourceError as e:
        raise HTTPException(422, str(e)) from e
    finally:
        if src:
            src.close()
    assert manager
    people = manager.detector.detect(frame)
    safe, _ = faces.blur(frame, people)
    return {"snapshot": data_url(safe, 90), "report": {**report(frame, b.role, b.polygons), "people": len(people)}}


@app.get("/frame/{camera_id}", dependencies=[Depends(secret)])
def frame(camera_id: str) -> Response:
    assert manager
    w = manager.running.get(camera_id)
    if not w or w[1].latest is None:
        raise HTTPException(404, "No picture yet")
    safe, _ = faces.blur(w[1].latest, w[1].boxes)
    for b in w[1].boxes:
        cv2.rectangle(safe, (int(b.x), int(b.y)), (int(b.x + b.w), int(b.y + b.h)), (80, 180, 90), 1)
    return Response(cv2.imencode(".jpg", safe, [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes(), media_type="image/jpeg")


class Scene(BaseModel):
    scope: str
    camera: str = Field(pattern="^(dining|kitchen|store)$")
    table: int | None = Field(default=None, ge=1, le=6)
    state: str = Field(pattern="^(clean|dirty|people|eating|cleaning|ok|no_cap|empty|rat|person|day)$")


@app.post("/demo/scene", dependencies=[Depends(secret)])
def demo_scene(b: Scene) -> dict:
    if b.camera == "dining":
        if b.table is None:
            raise HTTPException(422, "Choose a table")
        DEMO.table(b.scope, b.table, b.state)
    else:
        DEMO.mode(b.scope, b.camera, b.state)
    return {"ok": True}
