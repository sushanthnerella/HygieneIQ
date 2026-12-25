import ipaddress
import socket
import threading

from app import link
from app.check import safe_frame
from app.sources import SourceError


class Reply:
    def __init__(self, body=None, status=200):
        self.body, self.status_code = body, status

    def json(self):
        return self.body

    def raise_for_status(self):
        pass


class Web:
    """Stands in for the hosted server."""

    def __init__(self, config):
        self.config, self.posts = config, []

    def get(self, _):
        return Reply(self.config)

    def post(self, path, json=None, timeout=None):
        self.posts.append((path, json))
        return Reply({})


def serve(answer: bytes) -> int:
    s = socket.create_server(("127.0.0.1", 0))

    def run():
        while True:
            try:
                c, _ = s.accept()
            except OSError:
                return
            with c:
                c.recv(500)
                c.sendall(answer)

    threading.Thread(target=run, daemon=True).start()
    return s.getsockname()[1]


def test_finds_cameras_and_ignores_other_devices():
    camera, web = serve(b"RTSP/1.0 401 Unauthorized\r\nCSeq: 1\r\nServer: CP PLUS\r\n\r\n"), serve(b"HTTP/1.1 400 Bad Request\r\n\r\n")
    assert link.ask_maker("127.0.0.1", camera) == "CP PLUS"
    assert link.ask_maker("127.0.0.1", web) is None
    found = link.discover([ipaddress.ip_network("127.0.0.1/32")], (camera, web))
    assert found == [{"host": f"127.0.0.1:{camera}", "maker": "CP PLUS"}]


def test_searches_only_private_networks():
    assert all(n.is_private and n.prefixlen == 24 for n in link.private_networks())


def make(monkeypatch, config):
    monkeypatch.setenv("AI_PROVIDER", "fallback")
    x = link.Link("http://hosted.invalid", "key")
    x.m.http = Web(config)
    return x


def test_answers_a_question_and_explains_a_failure(monkeypatch, capsys):
    x = make(monkeypatch, {"cameras": [], "job": None, "watched": []})
    ask = {"id": "j1", "kind": "probe", "input": {"type": "http", "source": "http://127.0.0.1:9/x.jpg", "role": "dining"}}
    x.answer(ask)
    (path, body), = x.m.http.posts
    assert path == "/vision/job" and body["id"] == "j1" and not body["ok"] and "No picture from this camera" in body["error"]
    x.m.sync()
    assert "Now add a camera" in capsys.readouterr().out


def test_unexpected_errors_do_not_leak_the_camera_password(monkeypatch):
    x = make(monkeypatch, {"cameras": []})
    monkeypatch.setattr(x, "work", lambda _: (_ for _ in ()).throw(ValueError("rtsp://admin:secret@host")))
    x.answer({"id": "j2", "kind": "probe", "input": {}})
    assert "secret" not in str(x.m.http.posts)
    monkeypatch.setattr(x, "work", lambda _: (_ for _ in ()).throw(SourceError("No picture")))
    x.answer({"id": "j3", "kind": "probe", "input": {}})
    assert x.m.http.posts[-1][1]["error"] == "No picture"


def test_no_live_picture_before_the_first_frame():
    assert safe_frame(type("W", (), {"latest": None, "boxes": []})()) is None
