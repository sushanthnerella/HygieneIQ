"""One worker per camera: read, gate on motion, detect, smooth, report to the web app."""
from __future__ import annotations

import base64
import logging
import os
import threading
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor

import cv2
import httpx
import numpy as np

from . import faces, headcover, health, tabletop
from .detector import Box, PersonDetector
from .motion import MotionGate, small_mover
from .occupancy import OccupancySmoother, assign, point_in_polygon
from .sources import Source, SourceError

log = logging.getLogger("vision")
HEARTBEAT = 5.0  # seconds between reports when nothing changes
RECHECK = 20.0  # seconds between looks at a table still waiting to be clean
COOLDOWN = 600.0  # at most one event of a kind every 10 minutes
OFFLINE_AFTER = 5  # missed reads


def data_url(img: np.ndarray, quality: int = 80) -> str:
    return "data:image/jpeg;base64," + base64.b64encode(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])[1]).decode()


def ai_settings() -> dict:
    return {"url": os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/"), "model": os.environ.get("OLLAMA_VISION_MODEL", "gemma3:4b"), "provider": os.environ.get("AI_PROVIDER", "auto")}


class CameraWorker:
    """step() is pure enough to test: give it frames and a clock, look at what it posts."""

    def __init__(self, cfg: dict, detector: PersonDetector, post: Callable[[dict], dict | None], pool: ThreadPoolExecutor, reference: np.ndarray | None = None) -> None:
        self.cfg, self.detector, self.post, self.pool, self.ref = cfg, detector, post, pool, reference
        self.gate, self.smooth, self.freeze = MotionGate(), OccupancySmoother(), health.FreezeDetector()
        self.boxes: list[Box] = []
        self.latest: np.ndarray | None = None
        self.prev: np.ndarray | None = None
        self.last_post = 0.0
        self.sent: dict = {}
        self.sick: tuple[str, int] = ("ok", 0)
        self.health = "ok"
        self.jobs: dict[str, Future] = {}
        self.checked: dict[str, float] = {}
        self.cool: dict[str, float] = {}
        self.streak: dict[str, int] = {}
        self.missed = 0
        self.reply: dict = {"checkTables": [], "closed": False, "cleaningWindow": False, "detections": cfg.get("detections", [])}

    def on(self, key: str) -> bool:
        return key in self.reply.get("detections", self.cfg.get("detections", []))

    def _health(self, frame: np.ndarray | None) -> str:
        if frame is None:
            self.missed += 1
            return "offline" if self.missed >= OFFLINE_AFTER else self.health
        self.missed = 0
        now = "frozen" if self.freeze.update(frame) else health.check(frame, self.ref) or "ok"
        if self.reply.get("closed") and now == "too_dark":
            now = "ok"  # lights off after closing is not a fault
        kind, n = self.sick
        self.sick = (now, n + 1 if now == kind else 1)
        return now if self.sick[1] >= 3 else self.health  # three frames in a row, so a flicker is ignored

    def _event(self, now: float, kind: str, label: str, frame: np.ndarray, confidence: float, seen: bool, need: int, zone: str = "") -> list[dict]:
        self.streak[kind] = self.streak.get(kind, 0) + 1 if seen else 0
        if self.streak[kind] < need or now - self.cool.get(kind, -1e9) < COOLDOWN:
            return []
        self.cool[kind] = now
        safe, _ = faces.blur(frame, self.boxes)
        return [{"type": kind, "label": label, "zone": zone, "confidence": round(confidence, 2), "model": "yolox-nano + rules", "experimental": True, "evidence": data_url(safe), "facesBlurred": True}]

    def step(self, frame: np.ndarray | None, now: float) -> dict | None:
        self.health = self._health(frame)
        tables: dict[str, dict] = {}
        events: list[dict] = []
        checks: list[dict] = []
        polys = self.cfg.get("polygons", {})
        if frame is not None:
            self.latest = frame
        if frame is not None and self.health == "ok":
            role = self.cfg["role"]
            moved = self.gate.changed(frame)
            if role == "wash":
                if self.on("night_pest") and self.reply.get("closed") and self.prev is not None:
                    self.boxes = self.detector.detect(frame) if moved else []
                    mover = small_mover(self.prev, frame) if not self.boxes else None
                    if mover is not None:
                        x, y, w, h = mover
                        marked = cv2.rectangle(frame.copy(), (x - 6, y - 6), (x + w + 6, y + h + 6), (0, 200, 255), 1)
                        events += self._event(now, "night_pest", "Small moving object at night", marked, 0.5, True, 2)
                    else:
                        self.streak["night_pest"] = 0
                self.prev = frame
            else:
                if moved:
                    self.boxes = self.detector.detect(frame)
                if role == "dining":
                    count = assign(self.boxes, polys)
                    tables = {k: {"occupied": self.smooth.update(k, n > 0)} for k, n in count.items()}
                    checks = self._checks(frame, now, polys)
                if role == "kitchen":
                    zones = self.cfg.get("zones") or [{"label": "", "polygon": [[0, 0], [9999, 0], [9999, 9999], [0, 9999]]}]
                    inside = [(b, z["label"]) for b in self.boxes for z in zones if point_in_polygon((b.x + b.w / 2, b.y + b.h * 0.6), z["polygon"])]
                    if self.on("head_cover"):
                        bare = [(b, z) for b, z in inside if headcover.uncovered(frame, b)]
                        events += self._event(now, "head_cover", "Head cover may be missing", frame, max((b.score for b, _ in bare), default=0) * 0.7, bool(bare), 3, bare[0][1] if bare else "")
                    if self.on("cleaning_activity") and self.reply.get("cleaningWindow"):
                        events += self._event(now, "cleaning_activity", "Cleaning activity seen", frame, 0.6, bool(inside) and moved, 30, inside[0][1] if inside else "")
        state = {"health": self.health, "tables": tables}
        if state == self.sent and not checks and not events and now - self.last_post < HEARTBEAT:
            return None
        self.sent, self.last_post = state, now
        body = {"cameraId": self.cfg["id"], "health": self.health, "tables": tables, "checks": checks, "events": events}
        reply = self.post(body)
        if reply:
            self.reply = reply
        return body

    def _checks(self, frame: np.ndarray, now: float, polys: dict) -> list[dict]:
        """Vision-model questions run one at a time in the background, so a slow model never delays occupancy."""
        done = []
        for k, job in list(self.jobs.items()):
            if job.done():
                del self.jobs[k]
                self.checked[k] = now
                done.append({"tableId": k, **job.result()})
        want = set(self.reply.get("checkTables", []))
        for k in list(self.checked):
            if k not in want and k not in self.jobs:
                del self.checked[k]  # next time this table empties it is looked at straight away
        for k in want:
            if k in polys and k not in self.jobs and now - self.checked.get(k, -1e9) >= RECHECK:
                ref = tabletop.crop(self.ref, polys[k]) if self.ref is not None and self.ref.shape == frame.shape else None
                self.jobs[k] = self.pool.submit(tabletop.check, tabletop.crop(frame, polys[k]), ref, **ai_settings())
        return done


class Manager:
    """Keeps workers in line with the camera list in the web app."""

    def __init__(self) -> None:
        self.web = os.environ.get("WEB_URL", "http://127.0.0.1:3000").rstrip("/")
        self.secret = os.environ.get("VISION_SHARED_SECRET", "")
        self.http = httpx.Client(base_url=f"{self.web}/api", headers={"x-vision-secret": self.secret}, timeout=10)
        self.detector = PersonDetector()
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.running: dict[str, tuple[dict, CameraWorker, threading.Event]] = {}
        self.stop = threading.Event()
        self.every = 3.0
        # The camera link listens in here (link.py).
        self.on_config: Callable[[dict], None] = lambda _: None
        self.on_problem: Callable[[Exception], None] = lambda e: log.warning("waiting for the web app: %s", e)

    def post(self, body: dict) -> dict | None:
        try:
            r = self.http.post("/vision/ingest", json=body)
            if r.status_code == 200:
                return r.json()
            log.warning("web app answered %s: %s", r.status_code, r.text[:200])
        except httpx.HTTPError as e:
            log.warning("web app not reachable: %s", e)
        return None

    def _reference(self, cfg: dict) -> np.ndarray | None:
        if not cfg.get("reference"):
            return None
        r = self.http.get(f"/vision/reference/{cfg['id']}")
        return cv2.imdecode(np.frombuffer(r.content, np.uint8), cv2.IMREAD_COLOR) if r.status_code == 200 else None

    def _loop(self, cfg: dict, worker: CameraWorker, stop: threading.Event) -> None:
        src = None
        while not stop.is_set():
            at = time.time()
            try:
                src = src or Source(cfg["type"], cfg["source"], cfg.get("scope", ""))
                worker.step(src.read(), at)
            except SourceError as e:
                log.warning("camera %s: %s", cfg["id"], e)
                worker.step(None, at)
            except Exception:
                log.exception("camera %s failed on a frame", cfg["id"])
            stop.wait(max(0.05, 1 / max(0.1, cfg.get("fps", 1)) - (time.time() - at)))
        if src:
            src.close()

    def sync(self) -> None:
        r = self.http.get("/vision/config")
        r.raise_for_status()
        answer = r.json()
        want = {c["id"]: c for c in answer["cameras"]}
        for cid, (cfg, _, stop) in list(self.running.items()):
            if want.get(cid) != cfg:
                stop.set()
                del self.running[cid]
        for cid, cfg in want.items():
            if cid not in self.running:
                stop, worker = threading.Event(), CameraWorker(cfg, self.detector, self.post, self.pool, self._reference(cfg))
                self.running[cid] = (cfg, worker, stop)
                threading.Thread(target=self._loop, args=(cfg, worker, stop), daemon=True, name=f"cam-{cid}").start()
        self.on_config(answer)

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                self.sync()
            except (httpx.HTTPError, ValueError) as e:
                self.on_problem(e)
            self.stop.wait(self.every)
        for _, _, s in self.running.values():
            s.set()
