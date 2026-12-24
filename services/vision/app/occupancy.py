"""Which table is each person at, and has that been true long enough to believe?"""
from __future__ import annotations

from collections import deque

from .detector import Box

Polygon = list[list[float]]


def point_in_polygon(p: tuple[float, float], poly: Polygon) -> bool:
    x, y = p
    inside = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def overlap(b: Box, poly: Polygon) -> float:
    """Share of the person's lower half that stands or sits on this table's ground."""
    pts = [(b.x + b.w * (i + 0.5) / 5, b.y + b.h * (0.5 + 0.5 * (j + 0.5) / 5)) for i in range(5) for j in range(5)]
    return sum(point_in_polygon(p, poly) for p in pts) / len(pts)


def assign(boxes: list[Box], polys: dict[str, Polygon], minimum: float = 0.4) -> dict[str, int]:
    """Each person counts for at most one table: the one they overlap most."""
    counts = dict.fromkeys(polys, 0)
    for b in boxes:
        best = max(((overlap(b, p), k) for k, p in polys.items()), default=(0, ""))
        if best[0] >= minimum:
            counts[best[1]] += 1
    return counts


class OccupancySmoother:
    """At 1 frame a second: 3 of the last 5 to become occupied, 5 empty in a row to become vacant."""

    def __init__(self, window: int = 5, enter: int = 3, leave: int = 5) -> None:
        self.window, self.enter, self.leave = max(window, leave), enter, leave
        self.seen: dict[str, deque[bool]] = {}
        self.state: dict[str, bool] = {}

    def update(self, key: str, present: bool) -> bool:
        q = self.seen.setdefault(key, deque(maxlen=self.window))
        q.append(present)
        if self.state.get(key):
            if len(q) >= self.leave and not any(list(q)[-self.leave :]):
                self.state[key] = False
        elif sum(q) >= self.enter:
            self.state[key] = True
        return self.state.setdefault(key, False)
