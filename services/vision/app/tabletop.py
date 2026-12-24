"""CAM-04: is there anything left on the table? A local vision model answers; simple rules stand in for it."""
from __future__ import annotations

import base64
import json
import logging
from pathlib import Path

import cv2
import httpx
import numpy as np

PROMPT = json.loads((Path(__file__).parent / "table_check.json").read_text())
log = logging.getLogger("vision")


def crop(frame: np.ndarray, poly: list[list[float]]) -> np.ndarray:
    """The middle of the polygon, where the table top is. Chairs and aisles are left out."""
    p = np.array(poly, np.float32)
    (x0, y0), (x1, y1) = p.min(0), p.max(0)
    mx, my = (x1 - x0) * 0.14, (y1 - y0) * 0.05
    h, w = frame.shape[:2]
    return frame[max(0, int(y0 + my)) : min(h, int(y1 - my * 3)), max(0, int(x0 + mx)) : min(w, int(x1 - mx))].copy()


def _centre(c: np.ndarray) -> np.ndarray:
    h, w = c.shape[:2]
    return c[int(h * 0.22) : int(h * 0.8), int(w * 0.2) : int(w * 0.8)]


def rules(c: np.ndarray, ref: np.ndarray | None) -> dict:
    """With a photo of the clean table: how much of it changed. Without: how much is white crockery."""
    img = cv2.GaussianBlur(_centre(c), (0, 0), 1.2).astype(np.int16)
    if ref is not None and ref.size:
        r = cv2.GaussianBlur(cv2.resize(_centre(ref), (img.shape[1], img.shape[0])), (0, 0), 1.2).astype(np.int16)
        d = img - r
        d -= np.median(d.reshape(-1, 3), axis=0).astype(np.int16)  # ignore overall lighting change
        share = float((np.abs(d).max(axis=2) > 32).mean())
        limit = 0.05
    else:
        hsv = cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV)
        share = float(((hsv[..., 1] < 45) & (hsv[..., 2] > 195)).mean())
        limit = 0.03
    return {"items": share > limit, "confidence": round(min(0.95, 0.55 + abs(share - limit) * 4), 2), "model": "rules"}


def check(c: np.ndarray, ref: np.ndarray | None, *, url: str, model: str, provider: str, timeout: float = 90) -> dict:
    if provider == "fallback":
        return rules(c, ref)
    big = cv2.resize(c, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC) if c.shape[1] < 320 else c
    img = base64.b64encode(cv2.imencode(".jpg", big, [cv2.IMWRITE_JPEG_QUALITY, 88])[1]).decode()
    try:
        r = httpx.post(
            f"{url}/api/chat",
            timeout=httpx.Timeout(timeout, connect=2),
            json={
                "model": model, "stream": False, "format": PROMPT["schema"], "keep_alive": "30m", "options": {"temperature": 0, "num_predict": 60},
                "messages": [{"role": "system", "content": PROMPT["system"]}, {"role": "user", "content": PROMPT["user"], "images": [img]}],
            },
        )
        r.raise_for_status()
        out = json.loads(r.json()["message"]["content"])
        return {"items": bool(out["items"]), "confidence": round(max(0.0, min(1.0, float(out["confidence"]))), 2), "model": model}
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as e:
        log.warning("table check fell back to rules: %s", e)
        return rules(c, ref)
