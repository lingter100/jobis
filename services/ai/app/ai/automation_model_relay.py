"""GPU의 외향 HTTPS 연결을 위한 제한된 모델 큐. import 시 서버를 시작하지 않는다.

공개 Uvicorn의 forwarded 주소는 신뢰하지 않는다. 모델 호출은 별도 실제 loopback
소켓에서만 받으며, GPU 작업자는 독립 서비스 토큰으로 next/result만 사용한다.
큐는 프로세스 메모리만 사용한다. 재시작·기한 경과·유실된 lease는 재실행하지 않는다.
"""

import asyncio
import hashlib
import hmac
import ipaddress
import json
import math
import os
import re
import threading
import time
import uuid
from collections import Counter, OrderedDict, deque
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

PREFIX = "/api/v1/automation-model-relay"
MODEL = "jobis-dom4b"
PORTS = {"new": 8893, "old": 8894}
ROUTES = {"/tokenize", "/v1/chat/completions"}
MAX_REQUEST_BYTES = 512 * 1024
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
MAX_PENDING = 4
# 작업자가 이 시간 넘게 보이지 않고 처리 중인 일감도 없으면 꺼진 것으로 보고 일감을 받지 않는다.
# 작업자는 쉴 때 0.2초마다 가져가지만 일감을 처리하는 동안(생성 최대 40초)에는 가져가지 않으므로,
# 마지막 가져가기 시각만으로 판단하지 않는다(ModelRelay._worker_gone). 값은 쉬는 작업자의 가장 긴 공백인
# 공개 요청 제한 10초 + 연결 오류 뒤 대기 2초에 여유를 둔 것이다.
WORKER_GRACE_SECONDS = 20.0
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43,128}\Z")
ID_RE = re.compile(r"[a-f0-9]{32}\Z")
router = APIRouter(prefix=PREFIX)


class RelayError(ValueError):
    def __init__(self, status, code):
        super().__init__(code)
        self.status, self.code = status, code


def encoded(value):
    try:
        return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()
    except (ValueError, TypeError, RecursionError):
        raise RelayError(400, "RELAY_JSON_INVALID") from None


def strict_json(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("DUPLICATE_KEY")
            result[key] = value
        return result

    def constant(_value):
        raise ValueError("INVALID_NUMBER")

    try:
        return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant)
    except (ValueError, UnicodeError, RecursionError, TypeError):
        raise RelayError(400, "RELAY_JSON_INVALID") from None


def validate_request(route, value):
    if not isinstance(route, str) or route not in ROUTES or not isinstance(value, dict) or value.get("model") != MODEL:
        raise RelayError(400, "RELAY_MODEL_REQUEST_INVALID")
    common = {"model", "messages", "add_generation_prompt", "add_special_tokens", "chat_template_kwargs"}
    allowed = common | ({"return_token_strs"} if route == "/tokenize" else
                        {"temperature", "max_tokens", "response_format", "seed"})
    messages = value.get("messages")
    valid = not set(value) - allowed and isinstance(messages, list) and 1 <= len(messages) <= 64
    valid = valid and all(isinstance(m, dict) and set(m) == {"role", "content"}
                         and isinstance(m["role"], str) and m["role"] in {"system", "user", "assistant"}
                         and isinstance(m["content"], str) for m in (messages or []))
    valid = valid and value.get("add_generation_prompt", True) is True
    valid = valid and value.get("add_special_tokens", False) is False
    valid = valid and value.get("chat_template_kwargs", {"enable_thinking": False}) == {"enable_thinking": False}
    if route == "/tokenize":
        valid = valid and value.get("return_token_strs", False) is False
    else:
        maximum, temperature = value.get("max_tokens", 128), value.get("temperature", 0)
        valid = valid and type(maximum) is int and 1 <= maximum <= 512
        valid = valid and type(temperature) in {int, float} and math.isfinite(temperature) and 0 <= temperature <= 2
        valid = valid and ("seed" not in value or type(value["seed"]) is int and value["seed"] == 214)
        fmt = value.get("response_format", {"type": "json_object"})
        valid = valid and isinstance(fmt, dict) and (
            fmt == {"type": "json_object"} or set(fmt) == {"type", "json_schema"}
            and fmt.get("type") == "json_schema" and isinstance(fmt.get("json_schema"), dict))
    if not valid:
        raise RelayError(400, "RELAY_MODEL_REQUEST_INVALID")
    if len(encoded(value)) > MAX_REQUEST_BYTES:
        raise RelayError(413, "RELAY_REQUEST_TOO_LARGE")


def validate_response(route, value):
    if not isinstance(value, dict) or set(value) != {"status", "body"}:
        raise RelayError(400, "RELAY_RESPONSE_INVALID")
    status, body = value["status"], value["body"]
    if type(status) is not int or status not in {200, 502, 503, 504} or not isinstance(body, dict):
        raise RelayError(400, "RELAY_RESPONSE_INVALID")
    if len(encoded(body)) > MAX_RESPONSE_BYTES:
        raise RelayError(413, "RELAY_RESPONSE_TOO_LARGE")
    if status != 200:
        if body not in [{"error": {"code": code}} for code in
                       ("MODEL_HTTP_ERROR", "MODEL_TIMEOUT", "MODEL_UNAVAILABLE", "MODEL_RESPONSE_INVALID")]:
            raise RelayError(400, "RELAY_RESPONSE_INVALID")
    elif route == "/tokenize":
        count, maximum, tokens = body.get("count"), body.get("max_model_len"), body.get("tokens")
        if (type(count) is not int or count < 1 or type(maximum) is not int or maximum < 1
                or tokens is not None and (not isinstance(tokens, list) or len(tokens) != count
                                          or any(type(t) is not int or t < 0 for t in tokens))):
            raise RelayError(400, "RELAY_RESPONSE_INVALID")
    else:
        choices = body.get("choices")
        if (not isinstance(choices, list) or len(choices) != 1 or not isinstance(choices[0], dict)
                or not isinstance(choices[0].get("message"), dict)
                or not isinstance(choices[0]["message"].get("content"), str)):
            raise RelayError(400, "RELAY_RESPONSE_INVALID")


@dataclass
class Task:
    id: str
    role: str
    route: str
    request: dict
    deadline: float
    done: threading.Event = field(default_factory=threading.Event)
    worker: str | None = None
    lease: str | None = None
    response: dict | None = None


class ModelRelay:
    def __init__(self, token, *, clock=time.monotonic, deadlines=None, worker_grace=WORKER_GRACE_SECONDS):
        if not isinstance(token, str) or not TOKEN_RE.fullmatch(token):
            raise ValueError("RELAY_STRONG_TOKEN_REQUIRED")
        self.token, self.clock = token, clock
        # 기존 AI tokenizer 8초 제한 안에 실패를 확정하며, 생성은 45초 client 제한보다 짧다.
        self.deadlines = deadlines or {"/tokenize": 7.0, "/v1/chat/completions": 40.0}
        self.lock = threading.Lock()
        self.pending, self.queue, self.completed = {}, deque(), OrderedDict()
        self.counts, self.servers, self.threads = Counter(), [], []
        self.closed = False
        self.last_worker_poll = None
        # 서버가 막 시작했을 때는 작업자가 다시 붙을 시간을 준다(연결 오류 뒤 2초마다 재시도).
        self.worker_grace, self.worker_seen = worker_grace, clock()

    def _worker_gone(self, now):
        """lock 안에서 부른다. 바쁜 작업자를 꺼진 것으로 보지 않도록 lease가 있는 일감이 남아 있으면 살아 있다고 본다.
        worker_seen은 가져가기·결과 전송, 그리고 lease가 있던 일감의 기한 만료 때 갱신한다."""
        if any(task.lease is not None for task in self.pending.values()):
            return False
        return now - self.worker_seen >= self.worker_grace

    def submit(self, role, route, value):
        if not isinstance(role, str) or role not in PORTS:
            raise RelayError(400, "RELAY_ROLE_INVALID")
        validate_request(route, value)
        task = Task(uuid.uuid4().hex, role, route, value, self.clock() + self.deadlines[route])
        with self.lock:
            if self.closed:
                raise RelayError(503, "RELAY_CLOSED")
            if len(self.pending) >= MAX_PENDING:
                self.counts["capacity_rejected"] += 1
                raise RelayError(429, "RELAY_CAPACITY")
            if self._worker_gone(self.clock()):
                # 기한(7초·40초)을 다 채워도 받아 갈 작업자가 없다. 호출 측은 200이 아니면 모두 모델 사용 불가로
                # 처리하므로, 모델에 닿지 못할 때 이미 쓰는 503 MODEL_UNAVAILABLE로 바로 답한다.
                self.counts["worker_unavailable"] += 1
                raise RelayError(503, "MODEL_UNAVAILABLE")
            self.pending[task.id] = task
            self.queue = deque(task_id for task_id in self.queue if task_id in self.pending)
            self.queue.append(task.id)
            self.counts["accepted"] += 1
        task.done.wait(max(0, task.deadline - self.clock()))
        with self.lock:
            self.pending.pop(task.id, None)
            if task.lease is not None:
                # 방금까지 이 일감을 처리하던 작업자는 결과 전송(거절됨)과 오류 대기 뒤에 다시 가져간다.
                self.worker_seen = max(self.worker_seen, self.clock())
            if task.response is None:
                self.counts["expired"] += 1
                raise RelayError(504, "RELAY_DEADLINE_EXCEEDED")
            self.counts["returned"] += 1
            return task.response

    def next(self, worker):
        if not isinstance(worker, str) or not ID_RE.fullmatch(worker):
            raise RelayError(400, "RELAY_WORKER_INVALID")
        with self.lock:
            if self.closed:
                raise RelayError(503, "RELAY_CLOSED")
            self.last_worker_poll = self.worker_seen = self.clock()
            while self.queue:
                task = self.pending.get(self.queue.popleft())
                if task is None or task.lease or task.deadline <= self.clock():
                    continue
                task.worker, task.lease = worker, uuid.uuid4().hex
                self.counts["leased"] += 1
                return {"id": task.id, "lease_id": task.lease, "role": task.role, "route": task.route,
                        "request": task.request, "expires_in_ms": max(0, int((task.deadline-self.clock())*1000))}
            return None

    def result(self, value):
        if not isinstance(value, dict) or set(value) != {"id", "lease_id", "worker_id", "response"}:
            raise RelayError(400, "RELAY_RESULT_INVALID")
        if any(not isinstance(value[k], str) or not ID_RE.fullmatch(value[k]) for k in
               ("id", "lease_id", "worker_id")):
            raise RelayError(400, "RELAY_RESULT_INVALID")
        receipt = (value["lease_id"], value["worker_id"], hashlib.sha256(encoded(value["response"])).digest())
        with self.lock:
            now = self.worker_seen = self.clock()
            for task_id, (_, expiry) in list(self.completed.items()):
                if expiry <= now:
                    del self.completed[task_id]
            previous = self.completed.get(value["id"])
            if previous:
                if previous[0] != receipt:
                    raise RelayError(409, "RELAY_RESULT_CONFLICT")
                return {"accepted": True, "duplicate": True}
            task = self.pending.get(value["id"])
            if task is None or task.deadline <= now:
                raise RelayError(409, "RELAY_STALE_RESULT")
            if task.lease != value["lease_id"] or task.worker != value["worker_id"]:
                raise RelayError(409, "RELAY_LEASE_MISMATCH")
            validate_response(task.route, value["response"])
            task.response = value["response"]
            # 같은 결과의 재전송만 받는다. 완료 이력에는 원문 대신 결과 해시만 보관한다.
            self.completed[task.id] = (receipt, now+120)
            while len(self.completed) > 128:
                self.completed.popitem(last=False)
            self.counts["completed"] += 1
            task.done.set()
            return {"accepted": True, "duplicate": False}

    def health(self):
        with self.lock:
            age = None if self.last_worker_poll is None else max(0, self.clock()-self.last_worker_poll)
            return {"status": "closed" if self.closed else "ready", "pending": len(self.pending),
                    "queued": sum(t.lease is None for t in self.pending.values()),
                    "leased": sum(t.lease is not None for t in self.pending.values()),
                    "counts": dict(self.counts), "max_pending": MAX_PENDING,
                    "worker_recently_seen": age is not None and age < 10,
                    "worker_last_poll_age_seconds": None if age is None else round(age, 3),
                    "request_limit_bytes": MAX_REQUEST_BYTES, "response_limit_bytes": MAX_RESPONSE_BYTES}

    def start(self, ports=None):
        """기본은 고정 포트. 시험만 임시 포트를 전달하며 모든 소켓은 실제 loopback에 묶는다."""
        if self.servers or self.closed:
            raise ValueError("RELAY_ALREADY_STARTED")
        values = PORTS if ports is None else ports
        if set(values) != set(PORTS):
            raise ValueError("RELAY_ROLE_INVALID")
        try:
            for role, port in values.items():
                server = _LoopbackServer(("127.0.0.1", port), _ModelHandler)
                server.relay, server.role = self, role
                self.servers.append(server)
        except OSError:
            for server in self.servers:
                server.server_close()
            self.servers.clear()
            raise ValueError("RELAY_PORT_UNAVAILABLE") from None
        for server in self.servers:
            thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .1}, daemon=True)
            thread.start()
            self.threads.append(thread)
        return self

    def close(self):
        with self.lock:
            self.closed = True
            for task in self.pending.values():
                if task.response is None:
                    task.response = {"status": 503, "body": {"error": {"code": "MODEL_UNAVAILABLE"}}}
                task.done.set()
        for server in self.servers:
            server.shutdown()
            server.server_close()
        for thread in self.threads:
            thread.join(timeout=1)


class _LoopbackServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, *args, **kwargs):
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(*args, **kwargs)

    def process_request(self, request, address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.slots.release()


class _ModelHandler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def reply(self, status, value):
        raw = encoded(value)
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            pass

    def discard_rejected_body(self):
        """작은 선언 본문만 소진해 Windows의 unread-body TCP reset을 피한다."""
        if self.body_read_started or self.headers.get("Transfer-Encoding"):
            return
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1:
            return
        try:
            remaining = int(lengths[0])
        except ValueError:
            return
        if not 0 < remaining <= MAX_REQUEST_BYTES:
            return
        # 비인가 요청이므로 파싱/큐 진입 없이 최대 1초·512KiB만 버린다.
        deadline = time.monotonic()+1
        timeout = self.connection.gettimeout()
        try:
            while remaining and time.monotonic() < deadline:
                self.connection.settimeout(max(.001, deadline-time.monotonic()))
                chunk = self.rfile.read1(min(remaining, 65536))
                if not chunk:
                    break
                remaining -= len(chunk)
        except OSError:
            pass
        finally:
            self.connection.settimeout(timeout)

    def do_POST(self):
        self.body_read_started = False
        try:
            host = self.headers.get("Host", "")
            if (not ipaddress.ip_address(self.client_address[0]).is_loopback
                    or host not in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}
                    or self.headers.get("Origin") or self.headers.get("Cookie")):
                raise RelayError(403, "RELAY_LOCAL_ONLY")
            if self.path not in ROUTES:
                raise RelayError(404, "RELAY_ROUTE_NOT_ALLOWED")
            if self.headers.get("Transfer-Encoding") or self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                raise RelayError(415, "RELAY_JSON_REQUIRED")
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if not 0 < length <= MAX_REQUEST_BYTES:
                raise RelayError(413, "RELAY_REQUEST_TOO_LARGE")
            self.body_read_started = True
            raw = self.rfile.read(length)
            if len(raw) != length:
                raise RelayError(400, "RELAY_BODY_INCOMPLETE")
            response = self.server.relay.submit(self.server.role, self.path, strict_json(raw))
            self.reply(response["status"], response["body"])
        except RelayError as error:
            self.discard_rejected_body()
            self.reply(error.status, {"error": {"code": error.code}})
        except TimeoutError:
            self.reply(408, {"error": {"code": "RELAY_BODY_TIMEOUT"}})


def start_model_relay_from_env():
    if os.environ.get("AUTOMATION_MODEL_RELAY_ENABLED") != "true":
        return None
    if os.environ.get("WEB_CONCURRENCY", "1") != "1":
        raise ValueError("RELAY_SINGLE_PROCESS_REQUIRED")
    return ModelRelay(os.environ.get("AUTOMATION_MODEL_RELAY_TOKEN", "")).start()


def _authenticated(request):
    relay = getattr(request.app.state, "model_relay", None)
    if not isinstance(relay, ModelRelay):
        raise HTTPException(503, "RELAY_DISABLED")
    supplied = request.headers.get("Authorization", "")
    expected = "Bearer " + relay.token
    if (request.url.query or request.headers.get("Origin") or request.headers.get("Cookie")
            or not supplied.isascii() or not hmac.compare_digest(supplied, expected)):
        raise HTTPException(401, "RELAY_AUTH_REQUIRED")
    return relay


async def _body(request, limit):
    if request.headers.get("Content-Type", "").split(";")[0] != "application/json":
        raise RelayError(415, "RELAY_JSON_REQUIRED")
    raw = bytearray()
    try:
        async with asyncio.timeout(5):
            async for chunk in request.stream():
                raw.extend(chunk)
                if len(raw) > limit:
                    raise RelayError(413, "RELAY_BODY_TOO_LARGE")
    except TimeoutError:
        raise RelayError(408, "RELAY_BODY_TIMEOUT") from None
    return strict_json(raw)


@router.get("/health")
async def relay_health(request: Request):
    return JSONResponse(_authenticated(request).health(), headers={"Cache-Control": "no-store"})


@router.post("/next")
async def relay_next(request: Request):
    relay = _authenticated(request)
    try:
        body = await _body(request, 1024)
        if not isinstance(body, dict) or set(body) != {"worker_id"}:
            raise RelayError(400, "RELAY_WORKER_INVALID")
        return JSONResponse({"task": relay.next(body["worker_id"])}, headers={"Cache-Control": "no-store"})
    except RelayError as error:
        return JSONResponse({"code": error.code}, status_code=error.status)


@router.post("/result")
async def relay_result(request: Request):
    relay = _authenticated(request)
    try:
        body = await _body(request, MAX_RESPONSE_BYTES+1024)
        return JSONResponse(relay.result(body), headers={"Cache-Control": "no-store"})
    except RelayError as error:
        return JSONResponse({"code": error.code}, status_code=error.status)
