"""CAM-12: is this camera still useful? Compared with a reference frame taken at setup."""
from __future__ import annotations

import cv2
import numpy as np


def _gray(img: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)


def sharpness(img: np.ndarray) -> float:
    # A light blur first, so sensor noise does not pass for detail.
    return float(cv2.Laplacian(cv2.GaussianBlur(_gray(img), (0, 0), 1.4), cv2.CV_64F).var())


def is_dark(img: np.ndarray) -> bool:
    g = _gray(img)
    return float(g.mean()) < 28 and float(np.percentile(g, 95)) < 70


def _edges(img: np.ndarray) -> np.ndarray:
    g = cv2.GaussianBlur(cv2.resize(_gray(img), (192, 128), interpolation=cv2.INTER_AREA), (0, 0), 1.0).astype(np.float32)
    return cv2.GaussianBlur(cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)), (0, 0), 1.5)


def view_match(img: np.ndarray, ref: np.ndarray) -> float:
    """Share of the picture whose edges still line up with the reference. People and dishes change only a few cells."""
    a, b = _edges(img), _edges(ref)
    ok = total = 0
    for y in range(0, 128, 32):
        for x in range(0, 192, 32):
            p, q = a[y : y + 32, x : x + 32], b[y : y + 32, x : x + 32]
            if q.std() < 4:
                continue  # blank wall: says nothing
            total += 1
            p0, q0 = p - p.mean(), q - q.mean()
            ok += float((p0 * q0).sum() / (np.sqrt((p0**2).sum() * (q0**2).sum()) + 1e-6)) > 0.45
    return ok / total if total else 1.0


def check(img: np.ndarray, ref: np.ndarray | None) -> str | None:
    if is_dark(img):
        return "too_dark"
    if ref is None:
        return None  # a plain wall has little detail, so blur can only be judged against this camera's own reference
    if ref.shape != img.shape:
        ref = cv2.resize(ref, (img.shape[1], img.shape[0]))
    if sharpness(img) < sharpness(ref) * 0.2:
        return "blurred"
    return "blocked_or_moved" if view_match(img, ref) < 0.5 else None


class FreezeDetector:
    """Live video always has a little noise; identical frames mean the stream has hung."""

    def __init__(self, limit: int = 30) -> None:
        self.limit, self.last, self.same = limit, 0, 0

    def update(self, frame: np.ndarray) -> bool:
        h = hash(frame.tobytes())
        self.same = self.same + 1 if h == self.last else 0
        self.last = h
        return self.same >= self.limit
