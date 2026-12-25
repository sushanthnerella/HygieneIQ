"""One look at a camera: what it sees and what it is good for. Used by the hosted service and by the camera link."""
from __future__ import annotations

import cv2
import numpy as np

from . import faces
from .detector import PersonDetector
from .runner import CameraWorker, data_url
from .sources import Source
from .suitability import report


def check_camera(detector: PersonDetector, kind: str, source: str, role: str, polygons: dict, scope: str = "") -> dict:
    src = Source(kind, source, scope)
    try:
        frame = src.wait_first()
    finally:
        src.close()
    people = detector.detect(frame)
    safe, _ = faces.blur(frame, people)
    return {"snapshot": data_url(safe, 90), "report": {**report(frame, role, polygons), "people": len(people)}}


def boxed(worker: CameraWorker) -> np.ndarray | None:
    """The newest picture with faces blurred and people outlined."""
    if worker.latest is None:
        return None
    safe, _ = faces.blur(worker.latest, worker.boxes)
    for b in worker.boxes:
        cv2.rectangle(safe, (int(b.x), int(b.y)), (int(b.x + b.w), int(b.y + b.h)), (80, 180, 90), 1)
    return safe


def safe_frame(worker: CameraWorker) -> str | None:
    f = boxed(worker)
    return None if f is None else data_url(f, 70)
