from __future__ import annotations

import cv2
import numpy as np


def _small(img: np.ndarray) -> np.ndarray:
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    return cv2.GaussianBlur(cv2.resize(g, (160, 160 * g.shape[0] // g.shape[1]), interpolation=cv2.INTER_AREA), (0, 0), 1.2)


class MotionGate:
    """CAM-11: only analyse a frame that differs from the last one analysed."""

    def __init__(self, level: int = 12, share: float = 0.003) -> None:
        self.level, self.share = level, share
        self.last: np.ndarray | None = None

    def changed(self, frame: np.ndarray) -> bool:
        s = _small(frame)
        if self.last is None or self.last.shape != s.shape or (cv2.absdiff(s, self.last) > self.level).mean() > self.share:
            self.last = s
            return True
        return False


def small_mover(prev: np.ndarray, cur: np.ndarray) -> tuple[int, int, int, int] | None:
    """A rat-sized thing that moved between two frames of an otherwise still room (CAM-15)."""
    if prev.shape != cur.shape:
        return None
    a, b = (cv2.GaussianBlur(cv2.cvtColor(i, cv2.COLOR_BGR2GRAY), (0, 0), 1.6) for i in (prev, cur))
    diff = cv2.dilate((cv2.absdiff(a, b) > 14).astype(np.uint8), np.ones((5, 5), np.uint8))
    area = cur.shape[0] * cur.shape[1]
    found = [cv2.boundingRect(c) for c in cv2.findContours(diff, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0] if cv2.contourArea(c) > area * 0.0006]
    if not found or len(found) > 4 or sum(w * h for _, _, w, h in found) > area * 0.06:
        return None  # nothing, a lighting change, or something much bigger
    return max(found, key=lambda r: r[2] * r[3])
