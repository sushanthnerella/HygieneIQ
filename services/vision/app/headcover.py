"""CAM-13, experimental. Looks for dark hair where a light cap or hairnet should be. Only judges people close to the camera."""
from __future__ import annotations

import cv2
import numpy as np

from .detector import Box

MIN_HEIGHT = 150


def uncovered(frame: np.ndarray, b: Box) -> bool:
    if b.h < MIN_HEIGHT:
        return False
    top = frame[max(0, int(b.y + b.h * 0.015)) : int(b.y + b.h * 0.07), max(0, int(b.x + b.w * 0.36)) : int(b.x + b.w * 0.6)]
    if top.size == 0:
        return False
    return float(np.median(cv2.cvtColor(top, cv2.COLOR_BGR2HSV)[..., 2])) < 95
