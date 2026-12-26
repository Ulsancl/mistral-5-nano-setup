"""Loopback tests for the real M5 handlers with a silent local worker."""
import contextlib
import http.client
import http.server
import json
from pathlib import Path
import socket
import sys
import threading
import time
import unittest

APP = Path(__file__).resolve().parents[1] / "Mistral-5-Nano-Fast"
sys.path.insert(0, str(APP / "center"))
import host_code
import web
from runtime import visual, native_images
from m5_admission import GenerationQueue

CHAT = "/v1/chat/completions"
RESP = "/v1/responses"
IMAGE = {"type": "input_image", "image_url": "data:image/png;base64,AA=="}


class Worker(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        obj = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.calls.append((self.path, obj))
        if obj.get("stream"):
            if obj.get("first"):
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                self.wfile.write(b"data: hello\n\n")
            self.server.started.set()
            self.connection.settimeout(4)
            try:
                if not self.connection.recv(1):
                    self.server.closed.set()
            except ConnectionError:
                self.server.closed.set()
            return
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"{}")


class Engine:
    profile = "turbolong"
    local_images = True
    context = 10000

    def __init__(self, port):
        self.port = port
        self.generation_queue = GenerationQueue()
        self.routes = []

    @contextlib.contextmanager
    def acquire(self, mode):
        self.routes.append(mode)
        yield self.port, mode, "mock"


def wait_for(check):
    end = time.monotonic() + 3
    while time.monotonic() < end:
        if check():
            return
        time.sleep(.01)
    raise AssertionError("서버 상태 전환 시간 초과")


class TestProxy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.worker = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Worker)
        cls.server = web.Server(("127.0.0.1", 0), host_code.Handler)
        cls.server.engine = Engine(cls.worker.server_port)
        for server in (cls.worker, cls.server):
            threading.Thread(target=server.serve_forever, args=(.02,), daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        for server in (cls.server, cls.worker):
            server.shutdown()
            server.server_close()

    def setUp(self):
        self.worker.calls = []
        self.worker.started = threading.Event()
        self.worker.closed = threading.Event()

    def post(self, path, data, stream=False, trusted=True):
        client = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=4)
        headers = {"Content-Type": "application/json"}
        if trusted:
            headers["X-M5-Cancel-Stream"] = "1"
        client.request("POST", path, json.dumps(data), headers)
        if stream:
            return client
        try:
            res = client.getresponse()
            body = res.read()
            self.assertEqual(res.status, 200, body)
        finally:
            client.close()

    def test_opt_in_budget_alias(self):
        for effort in ("low", "high", "max"):
            self.post(CHAT, dict(model="m5-code-budget", messages=[], max_tokens=8192,
                                 reasoning_budget_tokens=6144, reasoning_effort=effort))
            _, payload = self.worker.calls[-1]
            self.assertEqual(payload["model"], "mistral-5-nano-local")
            self.assertEqual(payload["reasoning_effort"], effort)
            self.assertEqual(payload["reasoning_budget_tokens"], 6144)
            self.assertEqual(payload["max_tokens"], 8192)
        for budget in (-1, True, 8192):
            conn = self.post(CHAT, dict(model="m5-code-budget", max_tokens=8192,
                                        reasoning_budget_tokens=budget), True)
            try:
                response = conn.getresponse()
                self.assertEqual(response.status, 400)
                response.read()
            finally:
                conn.close()
        self.post(CHAT, dict(model="m5-code-high", messages=[], max_tokens=9000, reasoning_budget_tokens=1))
        self.assertNotIn("max_tokens", self.worker.calls[-1][1])
        self.assertNotIn("reasoning_budget_tokens", self.worker.calls[-1][1])

    def test_vision_chat_responses_count(self):
        queue = self.server.engine.generation_queue
        for path, field in [(CHAT, "messages"), (RESP, "input")]:
            for native in [True, False]:
                part = IMAGE if native else {"type": "input_image", "image_url": "https://example.invalid/a"}
                data = {field: [{"role": "user", "content": [part]}]}
                before = queue.sample()["completed"]
                self.post(path, data)
                wait_for(lambda: queue.sample()["completed"] == before + 1)
                with queue.enter(False):
                    self.post(path + "/input_tokens", data)
                self.assertEqual(self.server.engine.routes[-2:], (["fast"] if native else ["vision"]) * 2)
                self.assertEqual(self.worker.calls[-1][1][field], data[field])
        self.assertFalse(visual({"input": "image_url"}))
        self.assertTrue(native_images({"input": [IMAGE]}))
        self.assertFalse(native_images({"input": [IMAGE, {"type": "video"}]}))

    def test_cancel_silent_or_streaming(self):
        queue = self.server.engine.generation_queue
        for size in [1024, 4096, 65536]:
            for first in [False, True]:
                with self.subTest(size=size, first=first):
                    self.worker.started.clear()
                    self.worker.closed.clear()
                    data = {"stream": True, "first": first, "input": "X"*size}
                    client = self.post(RESP if first else CHAT, data, True)
                    self.assertTrue(self.worker.started.wait(3))
                    client.close()
                    self.assertTrue(self.worker.closed.wait(3))
                    wait_for(lambda: not queue.sample()["serving"])
                    self.post(CHAT, {"messages": []})
                    wait_for(lambda: not queue.sample()["serving"])

    def test_cancel_waiting(self):
        queue = self.server.engine.generation_queue
        for size in [1024, 4096, 65536]:
            with queue.enter(False):
                client = self.post(RESP, {"stream": True, "input": "한"*size}, True)
                wait_for(lambda: queue.sample()["waiting"] == 1)
                client.close()
                wait_for(lambda: queue.sample()["waiting"] == 0)
        self.assertEqual(self.worker.calls, [])

    def test_unmarked_half_close_does_not_cancel(self):
        client = self.post(CHAT, {"messages": []}, True, trusted=False)
        try:
            client.sock.shutdown(socket.SHUT_WR)
            self.assertEqual(client.getresponse().read(), b"{}")
        finally:
            client.close()


if __name__ == "__main__":
    unittest.main()
