from __future__ import annotations

import hmac
import logging
import os
import threading
from contextlib import asynccontextmanager

import cv2
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from pydantic import BaseModel, Field

from .check import boxed, check_camera
from .runner import Manager
from .sources import DEMO, SourceError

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
    assert manager
    try:
        # This picture becomes the camera's idea of a clean table, so the demo always gives its tidy, empty room.
        return check_camera(manager.detector, b.type, b.source, b.role, b.polygons, "" if b.type == "demo" else b.scope)
    except SourceError as e:
        raise HTTPException(422, str(e)) from e


@app.get("/frame/{camera_id}", dependencies=[Depends(secret)])
def frame(camera_id: str) -> Response:
    assert manager
    w = manager.running.get(camera_id)
    safe = boxed(w[1]) if w else None
    if safe is None:
        raise HTTPException(404, "No picture yet")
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
