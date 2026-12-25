"""The camera link: runs on the restaurant's own PC, reads cameras on its network, and calls the hosted HygieneIQ.

Nothing is opened to the internet. Video stays here; only table states, blurred event pictures and, while someone is
looking at the Cameras page, a blurred live picture are sent.
    python -m app.link            uses link.json next to this folder
"""
from __future__ import annotations

import ipaddress
import json
import logging
import os
import platform
import socket
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
import numpy as np

HOME = Path(__file__).resolve().parent.parent
log = logging.getLogger("link")
PORTS = (554, 8554)


def private_networks() -> list[ipaddress.IPv4Network]:
    """This PC's home network(s), as the 256 addresses around each of its own private addresses."""
    mine = set()
    try:
        mine |= {str(a[4][0]) for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
    except OSError:
        pass
    try:  # sends nothing; it only asks which address would be used to reach the internet
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))
            mine.add(s.getsockname()[0])
    except OSError:
        pass
    ok = [a for a in map(ipaddress.ip_address, mine) if a.is_private and not a.is_loopback and not a.is_link_local]
    return sorted({ipaddress.ip_network(f"{a}/24", strict=False) for a in ok})


def ask_maker(host: str, port: int) -> str | None:
    """None when it is not a camera. Otherwise the name it gives itself, which is often empty."""
    try:
        with socket.create_connection((host, port), timeout=0.8) as s:
            s.settimeout(1.5)
            s.sendall(f"OPTIONS rtsp://{host}:{port}/ RTSP/1.0\r\nCSeq: 1\r\nUser-Agent: HygieneIQ\r\n\r\n".encode())
            answer = s.recv(1024).decode("latin1")
    except OSError:
        return None
    if not answer.startswith("RTSP/"):
        return None
    return next((x.split(":", 1)[1].strip()[:80] for x in answer.split("\r\n") if x.lower().startswith("server:")), "")


def discover(networks: list[ipaddress.IPv4Network] | None = None, ports: tuple[int, ...] = PORTS) -> list[dict]:
    """Looks for cameras and recorders on this PC's own network. It never tries a password."""
    hosts = [str(h) for n in (private_networks() if networks is None else networks) for h in n.hosts()][:1024]
    jobs = [(h, p) for h in hosts for p in ports]
    with ThreadPoolExecutor(64) as pool:
        found = [{"host": h if p == 554 else f"{h}:{p}", "maker": m} for (h, p), m in zip(jobs, pool.map(lambda j: ask_maker(*j), jobs), strict=True) if m is not None]
    return found


class Link:
    """Turns the ordinary camera manager into one that also answers questions and sends live pictures on request."""

    def __init__(self, web: str, key: str) -> None:
        os.environ.update(WEB_URL=web, DEPLOYMENT_MODE="onprem")  # cameras here have private addresses, and that is the point
        os.environ.setdefault("AI_PROVIDER", "auto")
        from .runner import Manager

        self.m = Manager()
        self.m.http = httpx.Client(base_url=f"{web.rstrip('/')}/api", headers={"x-camera-link": key, "x-computer": platform.node()}, timeout=15)
        self.m.on_config = self.on_config
        self.m.every = 2
        self.pool = ThreadPoolExecutor(2)
        self.watched: list[str] = []
        self.state = ""
        self.last_ok = time.time()

    def say(self, text: str) -> None:
        if text != self.state:
            self.state = text
            print(f"{time.strftime('%H:%M')}  {text}", flush=True)

    def on_config(self, cfg: dict) -> None:
        self.last_ok = time.time()
        self.watched = cfg.get("watched", [])
        n = len(cfg["cameras"])
        self.say(f"Connected. {n} camera{'' if n == 1 else 's'} in use." if n else "Connected. Now add a camera on the Cameras page.")
        if cfg.get("job"):
            self.pool.submit(self.answer, cfg["job"])

    def answer(self, job: dict) -> None:
        try:
            out = {"ok": True, "data": self.work(job)}
        except Exception as e:  # noqa: BLE001 - whatever went wrong, the person at the screen must get an answer
            log.info("job failed: %s", type(e).__name__)
            from .sources import SourceError

            out = {"ok": False, "error": str(e) if isinstance(e, SourceError) else "The camera could not be checked"}
        try:
            self.m.http.post("/vision/job", json={"id": job["id"], **out}, timeout=30)
        except httpx.HTTPError as e:
            log.warning("could not send the answer: %s", type(e).__name__)

    def work(self, job: dict) -> dict:
        if job["kind"] == "discover":
            self.say("Looking for cameras on this network.")
            return {"found": discover()}
        from .check import check_camera

        i = job["input"]
        self.say("Checking a camera.")
        return check_camera(self.m.detector, i["type"], i["source"], i["role"], i.get("polygons", {}))

    def frames(self) -> None:
        from .check import safe_frame

        while not self.m.stop.wait(2):
            for cid in self.watched:
                w = self.m.running.get(cid)
                img = safe_frame(w[1]) if w else None
                if img:
                    try:
                        self.m.http.post(f"/vision/frame/{cid}", json={"image": img, "facesBlurred": True})
                    except httpx.HTTPError:
                        pass

    def problem(self, e: Exception) -> None:
        if isinstance(e, httpx.HTTPStatusError) and e.response.status_code == 401:
            self.say("This copy was replaced. Download the camera link again from the Cameras page.")
            self.m.stop.set()
        elif time.time() - self.last_ok > 15:
            self.say("Cannot reach HygieneIQ. Check this PC's internet. Trying again.")

    def run(self) -> None:
        self.m.on_problem = self.problem
        threading.Thread(target=self.frames, daemon=True).start()
        self.m.run()


def main() -> int:
    logging.basicConfig(level=logging.WARNING, format="%(asctime)s %(message)s")
    np.seterr(all="ignore")
    try:
        c = json.loads((HOME / "link.json").read_text())
        web, key = c["web"], c["key"]
    except (OSError, ValueError, KeyError):
        print("link.json is missing. Download the camera link again from the Cameras page.")
        return 2
    print(f"HygieneIQ camera link, for {web}\nLeave this window open. Press Ctrl+C to stop.")
    link = Link(web, key)
    try:
        link.run()
    except KeyboardInterrupt:
        print("Stopped.")
        return 0
    return 3  # replaced: do not start again


if __name__ == "__main__":
    sys.exit(main())
