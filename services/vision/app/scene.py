"""Rendered dining room, kitchen and store for the demo cameras.

Everything is drawn (no photographs of real people), but frames go through the same detector,
smoother and vision check as real CCTV, including camera noise and JPEG artefacts.
"""
from __future__ import annotations

import math
import random

import cv2
import numpy as np

SKIN = [(92, 128, 176), (74, 104, 148), (110, 150, 200), (60, 88, 128)]
SHIRT = [(150, 60, 40), (50, 60, 170), (90, 130, 60), (70, 70, 75), (160, 150, 200), (40, 140, 200)]
HAIR = [(18, 18, 22), (25, 30, 40), (60, 60, 66)]


def _shade(img: np.ndarray, mask: np.ndarray, color, light=(-0.55, -0.8), gain=55, soft=9) -> None:
    """Fills a mask with fake volume: normals come from the blurred distance transform."""
    d = cv2.distanceTransform(mask, cv2.DIST_L2, 5)
    m = d.max() or 1
    h = np.sqrt(np.clip(1 - (1 - np.clip(d / m, 0, 1)) ** 2, 0, 1)) * m
    h = cv2.GaussianBlur(h, (0, 0), max(0.8, m / soft))
    gx, gy = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / 8, cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / 8
    lit = np.clip((gx * light[0] + gy * light[1]) * -1, -1, 1)
    base = np.array(color, np.float32)[None, None] + (lit * gain)[..., None]
    a = cv2.GaussianBlur(mask, (0, 0), 0.7).astype(np.float32)[..., None] / 255
    img[:] = np.clip(img * (1 - a) + base * a, 0, 255).astype(np.uint8)


def _capsule(shape, p, q, r1, r2) -> np.ndarray:
    m = np.zeros(shape[:2], np.uint8)
    n = 14
    for i in range(n + 1):
        t = i / n
        cv2.circle(m, (int(p[0] + (q[0] - p[0]) * t), int(p[1] + (q[1] - p[1]) * t)), max(1, int(r1 + (r2 - r1) * t)), 255, -1, cv2.LINE_AA)
    return m


def person(img: np.ndarray, x: int, y: int, h: int, seed: int, seated=False, facing=1, cap=False, phase=0.0) -> None:
    """Draws a figure with its feet (or seat) at (x, y). h is the full standing height in pixels."""
    r = random.Random(seed)
    skin, shirt, hair = r.choice(SKIN), r.choice(SHIRT), r.choice(HAIR)
    trousers = r.choice([(60, 45, 35), (40, 40, 45), (90, 80, 70), (80, 55, 40)])
    u = h / 7.6
    s = img.shape
    sway = math.sin(phase) * u * 0.12
    if seated:
        hip, foot = (x, y), None
        kn = (x + facing * u * 1.35, y + u * 0.2)
        for off in (0.35, -0.05):
            _shade(img, _capsule(s, (hip[0], hip[1] + off * u), (kn[0], kn[1] + off * u), u * 0.5, u * 0.42), trousers)
            _shade(img, _capsule(s, (kn[0], kn[1] + off * u), (kn[0] + facing * u * 0.05, kn[1] + u * 1.9), u * 0.36, u * 0.26), trousers)
            _shade(img, _capsule(s, (kn[0], kn[1] + u * 2.05), (kn[0] + facing * u * 0.55, kn[1] + u * 2.15), u * 0.22, u * 0.18), (30, 30, 34))
    else:
        hip = (x, y - u * 3.7)
        for k, off in enumerate((-0.38, 0.38)):
            step = math.sin(phase + k * math.pi) * u * 0.5
            foot = (x + off * u + step, y - u * 0.15)
            _shade(img, _capsule(s, (hip[0] + off * u, hip[1]), (x + off * u + step * 0.5, y - u * 1.9), u * 0.5, u * 0.38), trousers)
            _shade(img, _capsule(s, (x + off * u + step * 0.5, y - u * 1.9), foot, u * 0.37, u * 0.25), trousers)
            _shade(img, _capsule(s, foot, (foot[0] + facing * u * 0.45, foot[1] + u * 0.08), u * 0.22, u * 0.17), (30, 30, 34))
    sh = (hip[0] + sway + facing * u * 0.12, hip[1] - u * 2.35)
    torso = np.zeros(s[:2], np.uint8)
    outline = [(sh, 0.98, 0.25), (sh, 0.5, -0.12), (hip, 0.74, 0.2)]
    left, right = [(p[0] - u * dx, p[1] + u * dy) for p, dx, dy in outline], [(p[0] + u * dx, p[1] + u * dy) for p, dx, dy in outline]
    pts = np.array([left[0], left[1], right[1], right[0], right[2], left[2]], np.int32)
    cv2.fillPoly(torso, [pts], 255, cv2.LINE_AA)
    torso = cv2.threshold(cv2.GaussianBlur(torso, (0, 0), max(0.8, u * 0.16)), 110, 255, cv2.THRESH_BINARY)[1]
    _shade(img, _capsule(s, (sh[0], sh[1]), (sh[0] + facing * u * 0.05, sh[1] - u * 0.45), u * 0.27, u * 0.25), skin)
    _shade(img, torso, shirt)
    for side in (-1, 1):
        a = (sh[0] + side * u * 0.86, sh[1] + u * 0.25)
        el = (a[0] + side * u * 0.2 + (facing * u * 0.25 if seated else 0), a[1] + u * 1.15)
        ha = (el[0] + facing * u * (0.95 if seated else 0.25) + math.sin(phase + side) * u * 0.2, el[1] + u * (0.25 if seated else 0.95))
        _shade(img, _capsule(s, a, el, u * 0.31, u * 0.25), shirt)
        _shade(img, _capsule(s, el, ha, u * 0.21, u * 0.17), skin)
        _shade(img, _capsule(s, ha, (ha[0] + facing * u * 0.12, ha[1] + u * 0.1), u * 0.2, u * 0.16), skin)
    hx, hy = sh[0] + facing * u * 0.1, sh[1] - u * 0.98
    head = np.zeros(s[:2], np.uint8)
    cv2.ellipse(head, (int(hx), int(hy)), (max(2, int(u * 0.42)), max(2, int(u * 0.55))), 0, 0, 360, 255, -1, cv2.LINE_AA)
    top = np.zeros(s[:2], np.uint8)
    cv2.ellipse(top, (int(hx - facing * u * 0.08), int(hy - u * 0.12)), (max(2, int(u * 0.5)), max(2, int(u * 0.56))), 0, 0, 360, 255, -1, cv2.LINE_AA)
    _shade(img, top, (240, 240, 240) if cap else hair, gain=30)
    face = np.zeros(s[:2], np.uint8)
    cv2.ellipse(face, (int(hx + facing * u * 0.09), int(hy + u * 0.1)), (max(2, int(u * 0.36)), max(2, int(u * 0.45))), 0, 0, 360, 255, -1, cv2.LINE_AA)
    _shade(img, face, skin, gain=40)
    if u >= 9:  # features are visible only when the person is close enough
        fx, fy = hx + facing * u * 0.13, hy + u * 0.05
        for e in (-0.15, 0.17):
            cv2.ellipse(img, (int(fx + e * u), int(fy)), (max(1, int(u * 0.075)), max(1, int(u * 0.05))), 0, 0, 360, (28, 26, 30), -1, cv2.LINE_AA)
            cv2.line(img, (int(fx + (e - 0.1) * u), int(fy - u * 0.14)), (int(fx + (e + 0.1) * u), int(fy - u * 0.15)), hair, max(1, int(u * 0.05)), cv2.LINE_AA)
        dark = tuple(int(c * 0.72) for c in skin)
        cv2.line(img, (int(fx + 0.02 * u), int(fy + u * 0.02)), (int(fx + 0.05 * u), int(fy + u * 0.19)), dark, max(1, int(u * 0.05)), cv2.LINE_AA)
        cv2.ellipse(img, (int(fx + 0.02 * u), int(fy + u * 0.3)), (max(1, int(u * 0.13)), max(1, int(u * 0.045))), 0, 0, 360, (70, 66, 130), -1, cv2.LINE_AA)


# ---------- Dining room (camera 1), 640x360 ----------
W, H = 640, 360
# Table-top centre and half-width; the back row is smaller, as an elevated camera would see it.
TABLES = {1: (118, 172, 46), 2: (318, 168, 46), 3: (520, 172, 46), 4: (110, 286, 62), 5: (322, 290, 62), 6: (536, 286, 62)}


def table_polygon(n: int) -> list[list[int]]:
    """Table plus its chairs: people sitting here stand on this ground."""
    x, y, w = TABLES[n]
    return [[int(x - w * 1.5), int(y - w * 0.95)], [int(x + w * 1.5), int(y - w * 0.95)], [int(x + w * 1.5), int(y + w * 0.95)], [int(x - w * 1.5), int(y + w * 0.95)]]


def _plate(img, x, y, r, rnd, dirty=True):
    cv2.ellipse(img, (x, y + max(1, r // 7)), (r, int(r * 0.52)), 0, 0, 360, (70, 74, 82), -1, cv2.LINE_AA)
    cv2.ellipse(img, (x, y), (r, int(r * 0.52)), 0, 0, 360, (236, 238, 240), -1, cv2.LINE_AA)
    cv2.ellipse(img, (x, y), (int(r * 0.68), int(r * 0.34)), 0, 0, 360, (212, 216, 220), 1, cv2.LINE_AA)
    if dirty:
        for _ in range(4):
            c = rnd.choice([(40, 90, 170), (50, 120, 200), (60, 110, 80), (90, 190, 225)])
            cv2.ellipse(img, (x + rnd.randint(-r // 3, r // 3), y + rnd.randint(-r // 6, r // 6)), (max(2, r // 4), max(1, r // 7)), rnd.randint(0, 90), 0, 360, c, -1, cv2.LINE_AA)


def _glass(img, x, y, h, rnd):
    w = max(2, h // 3)
    cv2.rectangle(img, (x - w, y - h), (x + w, y), (205, 200, 190), -1, cv2.LINE_AA)
    cv2.rectangle(img, (x - w, y - int(h * rnd.uniform(0.3, 0.7))), (x + w, y), rnd.choice([(60, 90, 150), (90, 170, 215), (215, 225, 230)]), -1, cv2.LINE_AA)
    cv2.ellipse(img, (x, y - h), (w, max(1, w // 3)), 0, 0, 360, (240, 240, 240), 1, cv2.LINE_AA)


def _table(img, n, dishes, rnd):
    x, y, w = TABLES[n]
    d = int(w * 0.5)
    for sx in (-1, 1):  # chairs
        cx = int(x + sx * w * 1.28)
        cv2.rectangle(img, (cx - w // 5, y - int(w * 0.62)), (cx + w // 5, y + w // 5), (46, 66, 92), -1, cv2.LINE_AA)
        cv2.rectangle(img, (cx - w // 4, y + w // 6), (cx + w // 4, y + w // 3), (60, 84, 116), -1, cv2.LINE_AA)
        for lx in (-w // 5, w // 5):
            cv2.line(img, (cx + lx, y + w // 3), (cx + lx, y + int(w * 0.8)), (36, 50, 70), 2, cv2.LINE_AA)
    cv2.line(img, (x, y + d // 2), (x, y + int(w * 0.8)), (44, 48, 54), max(4, w // 8), cv2.LINE_AA)
    cv2.ellipse(img, (x, y + int(w * 0.82)), (w // 3, w // 9), 0, 0, 360, (40, 44, 50), -1, cv2.LINE_AA)
    cv2.ellipse(img, (x, y + max(3, w // 12)), (w, d), 0, 0, 360, (52, 78, 112), -1, cv2.LINE_AA)
    cv2.ellipse(img, (x, y), (w, d), 0, 0, 360, (104, 146, 190), -1, cv2.LINE_AA)
    for k in range(-3, 4):  # wood grain
        cv2.line(img, (x - int(w * 0.8 * (1 - abs(k) / 5)), y + k * d // 5), (x + int(w * 0.8 * (1 - abs(k) / 5)), y + k * d // 5), (98, 138, 181), 1, cv2.LINE_AA)
    if dishes:
        for sx in (-1, 1):
            _plate(img, x + int(sx * w * 0.5) + rnd.randint(-2, 2), y + rnd.randint(-2, 3), int(w * 0.3), rnd)
            _glass(img, x + int(sx * w * 0.2), y - int(d * 0.35), int(w * 0.28), rnd)
        cv2.ellipse(img, (x + rnd.randint(-3, 3), y + int(d * 0.45)), (int(w * 0.2), int(w * 0.12)), 0, 0, 360, (55, 95, 175), -1, cv2.LINE_AA)
        cv2.ellipse(img, (x, y + int(d * 0.45)), (int(w * 0.2), int(w * 0.12)), 0, 0, 360, (190, 195, 200), 2, cv2.LINE_AA)
        nx, ny = x + rnd.randint(-w // 5, w // 5), y + int(d * 0.1)
        cv2.fillPoly(img, [np.array([(nx, ny), (nx + w // 5, ny - w // 12), (nx + w // 4, ny + w // 9), (nx + w // 12, ny + w // 8)])], (244, 244, 246), cv2.LINE_AA)


def _room(img):
    for i in range(H):  # wall into floor
        c = (178 - i * 0.12, 190 - i * 0.12, 198 - i * 0.1) if i < 112 else (118 + (i - 112) * 0.1, 128 + (i - 112) * 0.1, 138 + (i - 112) * 0.1)
        img[i, :] = c
    for i in range(1, 9):
        y = 112 + int(i * i * 3.4)
        cv2.line(img, (0, y), (W, y), (108, 118, 128), 1, cv2.LINE_AA)
    for k in range(-14, 15):
        cv2.line(img, (W // 2 + k * 30, 112), (W // 2 + k * 90, H), (108, 118, 128), 1, cv2.LINE_AA)
    cv2.rectangle(img, (0, 106), (W, 113), (88, 98, 110), -1)
    for x in (70, 270, 470):
        cv2.rectangle(img, (x, 22), (x + 96, 78), (120, 96, 60), -1)
        cv2.rectangle(img, (x + 4, 26), (x + 92, 74), (214, 205, 188), -1)
    cv2.rectangle(img, (596, 14), (632, 106), (70, 92, 120), -1)


def camera_look(img: np.ndarray, seed: int, sigma=3.5, quality=62) -> np.ndarray:
    """Sensor noise, slight softness and the blocky compression of an NVR substream."""
    r = np.random.default_rng(seed)
    img = np.clip(cv2.GaussianBlur(img, (0, 0), 0.6).astype(np.float32) + r.normal(0, sigma, img.shape), 0, 255).astype(np.uint8)
    return cv2.imdecode(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])[1], cv2.IMREAD_COLOR)


def render_dining(states: dict[int, str], t: float = 0.0, seed: int = 0) -> np.ndarray:
    """states[table] is clean, dirty, people (seated, no food yet), eating or cleaning."""
    img = np.zeros((H, W, 3), np.uint8)
    _room(img)
    for n in sorted(TABLES, key=lambda k: TABLES[k][1]):
        x, y, w = TABLES[n]
        s = states.get(n, "clean")
        sit = int(w * 2.55)
        if s in ("people", "eating"):
            for sx in (-1, 1):
                person(img, int(x + sx * w * 1.22), y + w // 6, sit, n * 10 + sx, seated=True, facing=-sx, phase=t * 1.3 + n)
        if s == "cleaning":
            person(img, int(x - w * 0.9), y + int(w * 0.35), int(w * 3.0), n * 7, facing=1, phase=t * 2)
        _table(img, n, s in ("dirty", "eating"), random.Random(n * 31 + seed))
    return camera_look(img, int(t * 10) + seed * 997 + 1)


# ---------- Kitchen (camera 2), 640x480 ----------
KITCHEN_ZONES = {"Cooking line": [[20, 150], [620, 150], [620, 470], [20, 470]]}


def render_kitchen(mode: str = "ok", t: float = 0.0) -> np.ndarray:
    """mode is empty, ok (caps on), no_cap or cleaning."""
    h = 480
    img = np.full((h, W, 3), (196, 200, 202), np.uint8)
    for y in range(0, 190, 24):
        cv2.line(img, (0, y), (W, y), (180, 185, 188), 1)
    for x in range(0, W, 24):
        cv2.line(img, (x, 0), (x, 190), (180, 185, 188), 1)
    img[190:] = (118, 124, 128)
    cv2.rectangle(img, (180, 20), (460, 74), (150, 154, 158), -1)
    cv2.rectangle(img, (150, 74), (490, 88), (120, 124, 128), -1)
    if mode != "empty":
        person(img, 190, 440, 300, 3, cap=mode != "no_cap", phase=t)
        if mode != "cleaning":
            person(img, 460, 436, 290, 8, facing=-1, cap=True, phase=t + 1)
    cv2.rectangle(img, (0, 330), (W, 352), (206, 208, 210), -1)
    cv2.rectangle(img, (0, 352), (W, h), (150, 155, 160), -1)
    for x in (80, 300, 540):
        cv2.ellipse(img, (x, 328), (40, 13), 0, 0, 360, (60, 62, 66), -1, cv2.LINE_AA)
        cv2.ellipse(img, (x, 324), (34, 10), 0, 0, 360, (50, 110, 190), -1, cv2.LINE_AA)
    return camera_look(img, int(t * 10) + 5)


# ---------- Store and back door (camera 3), 352x288, infrared at night ----------
def render_store(mode: str = "empty", t: float = 0.0) -> np.ndarray:
    """mode is empty, rat, person or day."""
    w, h = 352, 288
    img = np.full((h, w, 3), 74, np.uint8)
    img[170:] = 58
    for y in (40, 84, 128):
        cv2.rectangle(img, (12, y + 30), (190, y + 35), (104, 104, 104), -1)
        for k in range(4):
            cv2.rectangle(img, (20 + k * 42, y), (52 + k * 42, y + 30), (86 + k * 9,) * 3, -1)
    cv2.rectangle(img, (252, 26), (330, 178), (96, 96, 96), -1)
    cv2.circle(img, (264, 106), 3, (150, 150, 150), -1)
    if mode == "rat":
        x = int(30 + (t * 34) % 300)
        y = 232 + int(4 * math.sin(t * 3))
        cv2.ellipse(img, (x, y), (13, 6), 0, 0, 360, (24, 24, 24), -1, cv2.LINE_AA)
        cv2.ellipse(img, (x + 13, y - 1), (6, 4), 0, 0, 360, (28, 28, 28), -1, cv2.LINE_AA)
        cv2.line(img, (x - 13, y), (x - 28, y - 5), (30, 30, 30), 2, cv2.LINE_AA)
        cv2.circle(img, (x + 16, y - 2), 1, (235, 235, 235), -1)
    if mode in ("person", "day"):
        person(img, 220, 270, 200, 5, phase=t)
    if mode == "day":
        img = np.clip(img.astype(np.float32) * 1.7 + 18, 0, 255).astype(np.uint8)
    else:
        img = cv2.cvtColor(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.COLOR_GRAY2BGR)
    return camera_look(img, int(t * 10) + 9, sigma=2.5)
