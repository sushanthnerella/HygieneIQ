"""What this camera can and cannot be used for, shown before anything is switched on (PRD section 9)."""
from __future__ import annotations

import math

import cv2
import numpy as np

from .health import is_dark, sharpness

MIN_TABLE = 40


def _size(poly) -> int:
    p = np.array(poly, np.float32)
    return int(math.sqrt(max(0.0, cv2.contourArea(p))))


def report(frame: np.ndarray, role: str, polys: dict[str, list]) -> dict:
    h, w = frame.shape[:2]
    bright = float(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).mean())
    dark, sharp = is_dark(frame) or bright < 40, sharpness(frame)
    tables = {k: {"pixels": _size(p), "ok": _size(p) >= MIN_TABLE} for k, p in polys.items()}
    big = bool(tables) and all(t["ok"] for t in tables.values())
    seen = not dark and sharp >= 0.5  # only a badly defocused lens falls below this

    def use(key, label, rating, why, allowed=True):
        return {"key": key, "label": label, "rating": rating, "why": why, "allowed": allowed and rating != "not_supported"}

    if role == "dining":
        why = "Draw the tables first" if not tables else "Every table is large enough" if big else f"Some tables are under {MIN_TABLE} x {MIN_TABLE} pixels. Move the camera closer or use fewer tables."
        uses = [
            use("table_occupancy", "Table occupied or vacant", "good" if big and seen else "poor", why, big and seen),
            use("table_clean", "Table clean or needs cleaning", "moderate" if big and seen else "poor", "Plates and glasses are visible, crumbs are not. Staff can correct it." if big else why, big and seen),
        ]
    elif role == "kitchen":
        uses = [
            use("people_count", "People in the kitchen", "good" if seen else "poor", "Works at low resolution", seen),
            use("head_cover", "Head cover", "best_effort", "Experimental. Only when the person is close to the camera.", seen and h >= 360),
            use("cleaning_activity", "Cleaning activity", "moderate" if seen else "poor", "Shows that someone was working in the zone, not how well it was cleaned", seen),
        ]
    else:
        uses = [use("night_pest", "Rats at night", "best_effort", "Only in a still, empty room during closed hours")]
    uses += [
        use("gloves", "Gloves and masks", "not_supported", "Too small to see at this resolution"),
        use("floor_spills", "Floor spills", "not_supported", "Not reliable on low-resolution video"),
        use("cockroaches", "Cockroaches", "not_supported", "Too small to see at this resolution"),
    ]
    score = round(100 * (0.35 * (not dark) + 0.3 * min(1.0, sharp / 5) + 0.35 * min(1.0, h / 360)))
    return {"width": w, "height": h, "brightness": round(bright), "brightness_ok": not dark, "sharpness": round(sharp), "score": score, "tables": tables, "uses": uses}
