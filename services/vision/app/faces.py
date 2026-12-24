"""CAM-18: faces are blurred before any picture is stored. Nothing here recognises anyone."""
from __future__ import annotations

import threading
from pathlib import Path

import cv2
import numpy as np

from .detector import Box

MODEL = Path(__file__).parent.parent / "models" / "face_detection_yunet_2023mar.onnx"
_net = None
_lock = threading.Lock()


def _faces(img: np.ndarray) -> list[tuple[float, float, float, float]]:
    global _net
    with _lock:
        if _net is None:
            _net = cv2.FaceDetectorYN.create(str(MODEL), "", (320, 320), 0.5)
        _net.setInputSize((img.shape[1], img.shape[0]))
        found = _net.detect(img)[1]
    return [] if found is None else [tuple(map(float, f[:4])) for f in found]


def blur(img: np.ndarray, people: list[Box]) -> tuple[np.ndarray, int]:
    """Blurs the head of every person found, plus any face found on its own. At low resolution the first does most of the work."""
    out = img.copy()
    areas = [(b.x + b.w * 0.1, b.y - b.h * 0.03, b.w * 0.8, b.h * 0.3) for b in people]
    areas += [(x - w * 0.25, y - h * 0.3, w * 1.5, h * 1.6) for x, y, w, h in _faces(img)]
    n = 0
    for x, y, w, h in areas:
        x0, y0, x1, y1 = max(0, int(x)), max(0, int(y)), min(img.shape[1], int(x + w)), min(img.shape[0], int(y + h))
        if x1 - x0 < 2 or y1 - y0 < 2:
            continue
        part = out[y0:y1, x0:x1]
        tiny = cv2.resize(part, (max(1, (x1 - x0) // 12), max(1, (y1 - y0) // 12)), interpolation=cv2.INTER_AREA)
        out[y0:y1, x0:x1] = cv2.GaussianBlur(cv2.resize(tiny, (x1 - x0, y1 - y0), interpolation=cv2.INTER_LINEAR), (0, 0), 4)
        n += 1
    return out, n
