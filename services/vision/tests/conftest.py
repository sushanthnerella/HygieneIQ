import http.server
import json
import threading

import pytest


@pytest.fixture
def httpserver_url():
    """A stand-in for Ollama that answers well, or with nonsense."""
    servers = []

    def make(kind: str) -> str:
        class H(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["content-length"])))
                assert body["messages"][1]["images"]
                text = '{"items": true, "confidence": 0.9}' if kind == "ok" else "no idea"
                out = json.dumps({"message": {"content": text}}).encode()
                self.send_response(200)
                self.end_headers()
                self.wfile.write(out)

            def log_message(self, *a):
                pass

        s = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        servers.append(s)
        return f"http://127.0.0.1:{s.server_port}"

    yield make
    for s in servers:
        s.shutdown()
