import cv2
import numpy as np
import pytest

from app import faces, health, tabletop
from app.detector import PersonDetector
from app.motion import MotionGate, small_mover
from app.occupancy import OccupancySmoother, assign, point_in_polygon
from app.scene import TABLES, render_dining, render_kitchen, render_store, table_polygon
from app.suitability import report

POLYS = {str(n): table_polygon(n) for n in TABLES}


@pytest.fixture(scope="session")
def detector():
    return PersonDetector()


# ---------- geometry ----------
def test_point_in_polygon_edges_and_concave():
    square = [[0, 0], [10, 0], [10, 10], [0, 10]]
    assert point_in_polygon((5, 5), square)
    assert not point_in_polygon((11, 5), square)
    u = [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]]
    assert not point_in_polygon((5, 8), u)
    assert point_in_polygon((1, 8), u)


# ---------- TC-CAM-02 ----------
def test_people_are_assigned_to_the_right_table(detector):
    frame = render_dining({4: "people", 3: "people"}, 1.0)
    counts = assign(detector.detect(frame), POLYS)
    assert counts["4"] == 2 and counts["3"] == 2
    assert sum(counts.values()) == 4


def test_empty_room_has_nobody(detector):
    assert detector.detect(render_dining({3: "dirty"}, 0.0)) == []


def test_table_4_turns_occupied_within_10_seconds_and_ignores_a_passer_by(detector):
    s = OccupancySmoother(window=5, enter=3, leave=5)
    seen = []
    for t in range(3):
        seen.append(s.update("4", assign(detector.detect(render_dining({}, float(t))), POLYS)["4"] > 0))
    assert seen == [False, False, False]
    assert s.update("4", True) is False  # one frame is not enough
    for _ in range(4):
        s.update("4", False)
    when = None
    for t in range(10):
        if s.update("4", assign(detector.detect(render_dining({4: "people"}, 10.0 + t)), POLYS)["4"] > 0) and when is None:
            when = t + 1
    assert when is not None and when <= 10


def test_a_short_occlusion_does_not_empty_the_table():
    s = OccupancySmoother(window=5, enter=3, leave=5)
    for _ in range(4):
        s.update("1", True)
    assert all(s.update("1", x) for x in (False, False, True, False, True))


# ---------- TC-CAM-03 ----------
@pytest.mark.parametrize("n", sorted(TABLES))
def test_rule_based_table_check_tells_dirty_from_clean(n):
    ref = tabletop.crop(render_dining({}, 0.0), POLYS[str(n)])
    clean = tabletop.crop(render_dining({}, 7.0), POLYS[str(n)])
    dirty = tabletop.crop(render_dining({n: "dirty"}, 7.0), POLYS[str(n)])
    assert tabletop.rules(clean, ref)["items"] is False
    assert tabletop.rules(dirty, ref)["items"] is True


def test_table_check_uses_ollama_and_falls_back(httpserver_url):
    crop = tabletop.crop(render_dining({4: "dirty"}, 0.0), POLYS["4"])
    ok = tabletop.check(crop, None, url=httpserver_url("ok"), model="m", provider="ollama")
    assert ok["items"] is True and ok["model"] == "m"
    bad = tabletop.check(crop, None, url=httpserver_url("bad"), model="m", provider="ollama")
    assert bad["model"] == "rules"
    down = tabletop.check(crop, None, url="http://127.0.0.1:1", model="m", provider="ollama")
    assert down["model"] == "rules"


# ---------- TC-CAM-05 ----------
def test_health_reports_each_problem_separately():
    ref = render_dining({}, 0.0)
    assert health.check(render_dining({1: "people", 5: "dirty"}, 3.0), ref) is None
    assert health.check(np.zeros_like(ref), ref) == "too_dark"
    assert health.check(cv2.GaussianBlur(ref, (0, 0), 9), ref) == "blurred"
    shifted = np.roll(ref, 170, axis=1)
    assert health.check(shifted, ref) == "blocked_or_moved"
    covered = ref.copy()
    cv2.rectangle(covered, (0, 0), (520, 360), (60, 70, 90), -1)
    assert health.check(covered, ref) == "blocked_or_moved"


def test_frozen_picture_is_noticed():
    f = health.FreezeDetector(limit=3)
    a = render_dining({}, 0.0)
    assert [f.update(a) for _ in range(5)] == [False, False, False, True, True]
    assert f.update(render_dining({}, 1.0)) is False


# ---------- motion and pests ----------
def test_motion_gate_skips_a_still_scene_but_not_a_changed_one():
    g = MotionGate()
    assert g.changed(render_dining({}, 0.0))  # the first frame always counts
    assert not g.changed(render_dining({}, 0.1))  # only sensor noise differs
    assert g.changed(render_dining({4: "people"}, 0.2))


def test_night_pest_motion_finds_a_rat_but_not_noise_or_a_person():
    base = render_store("empty", 0.0)
    assert small_mover(base, render_store("empty", 1.0)) is None
    x, y, w, h = small_mover(render_store("rat", 1.0), render_store("rat", 3.0))
    assert y > 190 and w * h < 3000
    assert small_mover(base, render_store("person", 1.0)) is None


# ---------- TC-CAM-06 ----------
def test_faces_are_blurred_before_an_image_is_kept(detector):
    frame = render_kitchen("no_cap", 0.0)
    boxes = detector.detect(frame)
    assert len(boxes) >= 2
    out, n = faces.blur(frame, boxes)
    assert n >= 2
    for b in boxes:
        x, y, w, h = b.x, b.y, b.w, b.h
        a = (slice(int(y + h * 0.02), int(y + h * 0.2)), slice(int(x + w * 0.35), int(x + w * 0.65)))
        before, after = (cv2.Laplacian(cv2.cvtColor(i[a], cv2.COLOR_BGR2GRAY), cv2.CV_64F).var() for i in (frame, out))
        assert after < before * 0.2
    assert np.array_equal(frame, render_kitchen("no_cap", 0.0))  # the original is not changed in place


# ---------- TC-CAM-01 ----------
def test_suitability_is_honest_about_low_resolution():
    dining = report(render_dining({}, 0.0), "dining", POLYS)
    assert dining["width"] == 640 and dining["height"] == 360
    assert dining["tables"]["1"]["pixels"] >= 40
    use = {u["key"]: u for u in dining["uses"]}
    assert use["table_occupancy"]["rating"] == "good"
    assert use["table_clean"]["rating"] == "moderate"
    for k in ("gloves", "floor_spills", "cockroaches"):
        assert use[k]["rating"] == "not_supported" and use[k]["allowed"] is False
    tiny = report(render_dining({}, 0.0), "dining", {"9": [[0, 0], [20, 0], [20, 20], [0, 20]]})
    assert {u["key"]: u for u in tiny["uses"]}["table_occupancy"]["allowed"] is False
    assert report(np.zeros((288, 352, 3), np.uint8), "wash", {})["brightness_ok"] is False
    kitchen = {u["key"]: u for u in report(render_kitchen("ok", 0.0), "kitchen", {})["uses"]}
    assert kitchen["people_count"]["rating"] == "good" and kitchen["head_cover"]["rating"] == "best_effort"


# ---------- kitchen ----------
def test_head_cover_check_is_best_effort(detector):
    from app.headcover import uncovered

    none = render_kitchen("ok", 0.0)
    assert [b for b in detector.detect(none) if uncovered(none, b)] == []
    one = render_kitchen("no_cap", 0.0)
    assert len([b for b in detector.detect(one) if uncovered(one, b)]) == 1
    far = render_dining({1: "people"}, 0.0)
    assert [b for b in detector.detect(far) if uncovered(far, b)] == []  # too small to judge, so no claim
