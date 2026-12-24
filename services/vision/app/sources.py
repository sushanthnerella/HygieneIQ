"""Camera sources: RTSP, HTTP (snapshot or MJPEG), bundled video files, and the rendered demo scenes."""
from __future__ import annotations

import ipaddress
import os
import socket
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

import cv2
import httpx
import numpy as np

from . import scene

SAMPLES = (Path(__file__).parent.parent / "samples").resolve()
MAX_WIDTH = 704  # work on the low-resolution substream size, whatever the camera sends


class SourceError(Exception):
    pass


def shrink(f: np.ndarray) -> np.ndarray:
    return f if f.shape[1] <= MAX_WIDTH else cv2.resize(f, (MAX_WIDTH, f.shape[0] * MAX_WIDTH // f.shape[1]), interpolation=cv2.INTER_AREA)


def check_public(uri: str) -> None:
    """On a hosted server the owner of one restaurant must not be able to point a "camera" at the server's own network."""
    host = urlsplit(uri).hostname or ""
    try:
        found = {str(a[4][0]).split("%")[0] for a in socket.getaddrinfo(host, None)}
    except OSError:
        return  # unknown name: it will simply show as offline
    if not all(ipaddress.ip_address(a).is_global for a in found):
        raise SourceError("On the hosted version, the camera needs a public address")


class DemoState:
    """What the rendered rooms currently show, per restaurant. Changed from the demo control panel."""

    def __init__(self) -> None:
        self.tables: dict[str, dict[int, str]] = {}
        self.modes: dict[str, dict[str, str]] = {}

    def table(self, scope: str, n: int, state: str) -> None:
        self.tables.setdefault(scope, {})[n] = state

    def mode(self, scope: str, cam: str, mode: str) -> None:
        self.modes.setdefault(scope, {})[cam] = mode

    def frame(self, scope: str, name: str) -> np.ndarray:
        t = time.time() % 1000
        m = self.modes.get(scope, {})
        if name == "dining":
            return scene.render_dining(dict(self.tables.get(scope, {})), t)
        if name == "kitchen":
            return scene.render_kitchen(m.get("kitchen", "ok"), t)
        if name == "store":
            return scene.render_store(m.get("store", "empty"), t)
        raise SourceError("Unknown demo scene")


DEMO = DemoState()


class Source:
    def __init__(self, kind: str, uri: str, scope: str = "") -> None:
        self.kind, self.uri, self.scope = kind, uri, scope
        self.cap: cv2.VideoCapture | None = None
        self.latest: np.ndarray | None = None
        self.stop = threading.Event()
        if kind == "file":
            path = (SAMPLES / uri).resolve()
            if path.parent != SAMPLES or not path.is_file():
                raise SourceError("That video file is not in the samples folder")
            self.uri = str(path)
        if kind in ("http", "rtsp") and os.environ.get("DEPLOYMENT_MODE") == "cloud":
            check_public(uri)
        if kind == "rtsp":  # read constantly and keep the newest frame, or the buffer falls behind
            threading.Thread(target=self._drain, daemon=True).start()

    def _open(self) -> cv2.VideoCapture | None:
        cap = cv2.VideoCapture(self.uri, cv2.CAP_FFMPEG, [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, 6000, cv2.CAP_PROP_READ_TIMEOUT_MSEC, 6000])
        return cap if cap.isOpened() else None

    def _drain(self) -> None:
        while not self.stop.is_set():
            cap = self._open()
            while cap is not None and not self.stop.is_set():
                ok, f = cap.read()
                if not ok:
                    break
                self.latest = f
            self.latest = None
            if cap is not None:
                cap.release()
            self.stop.wait(3)

    def read(self) -> np.ndarray | None:
        f = getattr(self, f"_read_{self.kind}")()
        return None if f is None else shrink(f)

    def _read_demo(self) -> np.ndarray:
        return DEMO.frame(self.scope, self.uri)

    def _read_rtsp(self) -> np.ndarray | None:
        f, self.latest = self.latest, None
        return f

    def _read_file(self) -> np.ndarray | None:
        if self.cap is None:
            self.cap = cv2.VideoCapture(self.uri)
        ok, f = self.cap.read()
        if not ok:  # loop the clip
            self.cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
            ok, f = self.cap.read()
        return f if ok else None

    def _read_http(self) -> np.ndarray | None:
        try:
            with httpx.stream("GET", self.uri, timeout=6, follow_redirects=False) as r:
                if r.status_code != 200:
                    return None
                data = b""
                for chunk in r.iter_bytes():
                    data += chunk
                    a = data.find(b"\xff\xd8")
                    b = data.find(b"\xff\xd9", a + 2)
                    if a >= 0 and b > a and "multipart" in r.headers.get("content-type", ""):
                        data = data[a : b + 2]  # one picture is enough from an MJPEG stream
                        break
                    if len(data) > 8_000_000:
                        return None
        except httpx.HTTPError:
            return None
        return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None

    def wait_first(self, seconds: float = 10) -> np.ndarray:
        end = time.time() + seconds
        while time.time() < end:
            f = self.read()
            if f is not None:
                return f
            if self.kind != "rtsp":
                break
            time.sleep(0.2)
        raise SourceError("No picture from this camera. Check the link, the password and the cable.")

    def close(self) -> None:
        self.stop.set()
        if self.cap is not None:
            self.cap.release()
