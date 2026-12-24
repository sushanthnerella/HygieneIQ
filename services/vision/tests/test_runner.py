import base64
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import pytest

from app import tabletop
from app.detector import PersonDetector
from app.runner import CameraWorker
from app.scene import TABLES, render_dining, render_kitchen, render_store, table_polygon
from app.sources import DEMO, Source, SourceError, shrink

POLYS = {f"t{n}": table_polygon(n) for n in TABLES}


@pytest.fixture(scope="module")
def detector():
    return PersonDetector()


@pytest.fixture(autouse=True)
def rules_only(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "fallback")


def worker(detector, role, detections, reply=None, ref=None, zones=None):
    sent = []

    def post(b):
        sent.append(b)
        return {"checkTables": [], "closed": False, "cleaningWindow": False, "detections": detections, **(reply or {})}

    cfg = {"id": "c1", "role": role, "polygons": POLYS if role == "dining" else {}, "zones": zones, "detections": detections}
    w = CameraWorker(cfg, detector, post, ThreadPoolExecutor(1), ref)
    return w, sent


def test_dining_reports_occupied_then_checks_the_empty_table(detector):
    reply = {"checkTables": []}
    ref = render_dining({}, 0.0)
    w, sent = worker(detector, "dining", ["table_occupancy", "table_clean"], reply, ref)
    for t in range(6):
        w.step(render_dining({4: "people"}, float(t)), float(t))
    assert sent[-1]["tables"]["t4"]["occupied"] is True and sent[-1]["tables"]["t1"]["occupied"] is False
    for t in range(6, 13):
        w.step(render_dining({4: "dirty"}, float(t)), float(t))
    assert sent[-1]["tables"]["t4"]["occupied"] is False
    reply["checkTables"] = ["t4"]
    got = []
    for t in range(13, 26):
        w.reply["checkTables"] = ["t4"]
        b = w.step(render_dining({4: "dirty"}, float(t)), float(t))
        for j in w.jobs.values():
            j.result()
        got += (b or {}).get("checks", [])
    assert len(got) == 1 and got[0]["tableId"] == "t4" and got[0]["items"] is True  # one look, then wait before looking again


def test_nothing_is_sent_while_nothing_changes(detector):
    w, sent = worker(detector, "dining", ["table_occupancy"])
    for i in range(20):
        w.step(render_dining({}, i / 5), i / 5)  # four seconds at 5 fps
    assert len(sent) == 1


def test_offline_and_dark_need_several_bad_frames(detector):
    w, sent = worker(detector, "kitchen", [], ref=render_kitchen("empty", 0))
    w.step(render_kitchen("ok", 0), 0)
    for i in range(4):
        w.step(None, 1 + i)
    assert w.health == "ok"
    w.step(None, 6)
    assert sent[-1]["health"] == "offline"
    for i in range(3):
        w.step(np.zeros((480, 640, 3), np.uint8) + np.uint8(i), 7 + i)
    assert sent[-1]["health"] == "too_dark"


def test_missing_cap_makes_one_blurred_event(detector):
    w, sent = worker(detector, "kitchen", ["head_cover"], zones=[{"label": "Cooking line", "polygon": [[0, 100], [640, 100], [640, 480], [0, 480]]}])
    for i in range(12):
        w.step(render_kitchen("no_cap", float(i)), float(i))
    ev = [e for b in sent for e in b["events"]]
    assert len(ev) == 1
    assert ev[0]["type"] == "head_cover" and ev[0]["zone"] == "Cooking line" and ev[0]["facesBlurred"] is True and ev[0]["experimental"] is True


def test_rat_is_reported_only_when_closed(detector):
    for closed, want in ((False, 0), (True, 1)):
        w, sent = worker(detector, "wash", ["night_pest"], {"closed": closed})
        for i in range(8):
            w.step(render_store("rat", 1.0 + i), float(i))
        assert len([e for b in sent for e in b["events"]]) == want


def test_sources_shrink_hd_and_stay_inside_the_samples_folder():
    assert shrink(np.zeros((1080, 1920, 3), np.uint8)).shape[1] == 704
    f = Source("file", "dining-640x360.mp4").read()
    assert f.shape == (360, 640, 3)
    with pytest.raises(SourceError):
        Source("file", "../app/main.py")
    DEMO.table("r1", 4, "people")
    assert not np.array_equal(Source("demo", "dining", "r1").read(), Source("demo", "dining", "r2").read())


def test_api_needs_the_shared_secret(monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setenv("VISION_SHARED_SECRET", "s3cret")
    monkeypatch.setenv("VISION_WORKERS", "0")
    from app.main import app

    with TestClient(app) as c:
        body = {"type": "demo", "source": "kitchen", "role": "kitchen", "scope": "x"}
        assert c.post("/probe", json=body).status_code == 401
        r = c.post("/probe", json=body, headers={"x-vision-secret": "s3cret"})
        assert r.status_code == 200 and r.json()["report"]["height"] == 480
        # The reference picture shows the tidy, empty room even if the demo is in the middle of a meal.
        DEMO.table("x", 5, "dirty")
        DEMO.table("x", 4, "people")
        r = c.post("/probe", json={**body, "source": "dining", "role": "dining"}, headers={"x-vision-secret": "s3cret"}).json()
        ref = cv2.imdecode(np.frombuffer(base64.b64decode(r["snapshot"].split(",")[1]), np.uint8), cv2.IMREAD_COLOR)
        assert tabletop.rules(tabletop.crop(render_dining({}, 0.0), POLYS["t5"]), tabletop.crop(ref, POLYS["t5"]))["items"] is False
        assert r["report"]["people"] == 0
        r = c.post("/probe", json={**body, "type": "file", "source": "dining-640x360.mp4", "role": "dining"}, headers={"x-vision-secret": "s3cret"}).json()
        assert r["report"]["people"] > 0  # so the app can ask for a new picture of the empty room
        r = c.post("/probe", json={**body, "type": "http", "source": "http://127.0.0.1:1/x.jpg"}, headers={"x-vision-secret": "s3cret"})
        assert r.status_code == 422 and "No picture" in r.json()["detail"]


def test_hosted_cameras_cannot_reach_the_servers_own_network(monkeypatch):
    """On AWS, http://169.254.169.254 hands out the server's own credentials."""
    from app.sources import Source, SourceError

    monkeypatch.setenv("DEPLOYMENT_MODE", "cloud")
    for kind, uri in [("http", "http://169.254.169.254/latest/meta-data"), ("http", "http://localhost:3000/a.jpg"), ("rtsp", "rtsp://user:pw@192.168.1.9/live"), ("http", "http://[::1]/x")]:
        with pytest.raises(SourceError, match="public address"):
            Source(kind, uri)
    monkeypatch.setenv("DEPLOYMENT_MODE", "onprem")  # in the restaurant, cameras are on the local network
    Source("http", "http://192.168.1.9/snap.jpg")
