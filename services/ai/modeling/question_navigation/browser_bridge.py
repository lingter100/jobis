"""시험 확장의 30분 연결. 쿠키 API 없이 일반 Chrome 안에서 관찰·탐색한다."""

import argparse
import json
import queue
import secrets
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Bridge:
    def __init__(self):
        self.pair = secrets.token_urlsafe(24)
        self.control = secrets.token_urlsafe(32)
        self.origin = None
        self.expires = time.monotonic() + 1800
        self.pending = queue.Queue(maxsize=1)
        self.results = {}
        self.lock = threading.Lock()


def handler(state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def respond(self, status, body):
            self.send_response(status)
            origin = self.headers.get("Origin")
            if origin and origin == state.origin:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())

        def do_POST(self):
            if time.monotonic() > state.expires:
                return self.respond(403, {"error": "CONNECTION_EXPIRED"})
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return self.respond(400, {"error": "LENGTH_INVALID"})
            if not 0 <= length <= 512_000:
                return self.respond(413, {"error": "TOO_LARGE"})
            origin = self.headers.get("Origin", "")
            if self.path == "/command":
                if origin or not secrets.compare_digest(self.headers.get("X-Jobis-Control", ""), state.control):
                    return self.respond(403, {"error": "CONTROL_DENIED"})
            else:
                if not secrets.compare_digest(self.headers.get("X-Jobis-Pair", ""), state.pair):
                    return self.respond(403, {"error": "PAIR_DENIED"})
                if not origin.startswith("chrome-extension://"):
                    return self.respond(403, {"error": "EXTENSION_ONLY"})
                with state.lock:
                    if self.path == "/connect" and state.origin is None:
                        state.origin = origin
                    if origin != state.origin:
                        return self.respond(403, {"error": "ORIGIN_MISMATCH"})
            try:
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    return self.respond(400, {"error": "OBJECT_REQUIRED"})
                if self.path == "/connect":
                    result = {"connected": True}
                elif self.path == "/poll":
                    result = {"command": None}
                    while not state.pending.empty():
                        try:
                            command = state.pending.get_nowait()
                        except queue.Empty:
                            break
                        with state.lock:
                            active = command["id"] in state.results
                        if active and command["deadline"] > time.time():
                            result = {"command": command}
                            break
                elif self.path == "/result":
                    with state.lock:
                        target = state.results.get(body["id"])
                    if target is None:
                        return self.respond(409, {"error": "UNKNOWN_COMMAND"})
                    target.put_nowait(body)
                    result = {"accepted": True}
                elif self.path == "/command":
                    if body.get("action") not in {"observe", "navigate", "click"}:
                        return self.respond(422, {"error": "ACTION_NOT_ALLOWED"})
                    command = {**body, "id": uuid.uuid4().hex, "deadline": time.time() + 40}
                    target = queue.Queue(maxsize=1)
                    with state.lock:
                        state.results[command["id"]] = target
                    try:
                        state.pending.put_nowait(command)
                        result = target.get(timeout=40)
                    finally:
                        with state.lock:
                            state.results.pop(command["id"], None)
                else:
                    return self.respond(404, {"error": "NOT_FOUND"})
                self.respond(200, result)
            except (ValueError, KeyError, queue.Empty, queue.Full):
                self.respond(409, {"error": "INVALID_OR_UNAVAILABLE"})

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--control-file", type=Path, required=True, help="Git 밖 개인 실행 경로")
    a = parser.parse_args()
    state = Bridge()
    server = ThreadingHTTPServer(("127.0.0.1", 18471), handler(state))
    a.control_file.write_text(json.dumps({"control": state.control, "pair": state.pair}), encoding="utf-8")
    print("현대자동차 시험 연결 코드: " + state.pair, flush=True)
    try:
        server.serve_forever()
    finally:
        a.control_file.unlink(missing_ok=True)
        server.server_close()


if __name__ == "__main__":
    main()
