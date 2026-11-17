"""CPU loopback·가짜 모델로 검증한다. 실제 GPU/서비스/브라우저는 호출하지 않는다."""

import copy
import json
import socket
import ssl
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import automation_model_relay as relay_module
from scripts import automation_model_relay_worker as worker_module

TOKEN = "test-only-" + "x" * 40
WORKER = "1" * 32
HEADERS = {"Authorization": "Bearer " + TOKEN}
PREFIX = relay_module.PREFIX


def request_body():
    return {"model": "jobis-dom4b", "messages": [{"role": "user", "content": "private-marker"}],
            "add_generation_prompt": True, "add_special_tokens": False,
            "chat_template_kwargs": {"enable_thinking": False}}


def reply(task, body=None):
    return {"id": task["id"], "lease_id": task["lease_id"], "worker_id": WORKER,
            "response": {"status": 200, "body": body or {"count": 2, "max_model_len": 8192, "tokens": [1, 2]}}}


def wait_pending(relay, count=1):
    end = time.monotonic()+2
    while time.monotonic() < end:
        if relay.health()["pending"] == count:
            return
        time.sleep(.005)
    raise AssertionError("CPU_TASK_NOT_QUEUED")


@pytest.fixture
def relay():
    value = relay_module.ModelRelay(TOKEN)
    yield value
    value.close()


def public_client(relay):
    app = FastAPI()
    app.state.model_relay = relay
    app.include_router(relay_module.router)
    return TestClient(app)


def test_lifecycle_disabled_default_and_no_ports_on_import(monkeypatch):
    monkeypatch.delenv("AUTOMATION_MODEL_RELAY_ENABLED", raising=False)
    monkeypatch.setattr(relay_module.ModelRelay, "start", lambda *_a: pytest.fail("unexpected bind"))
    assert relay_module.start_model_relay_from_env() is None
    monkeypatch.setenv("AUTOMATION_MODEL_RELAY_ENABLED", "true")
    monkeypatch.setenv("WEB_CONCURRENCY", "2")
    with pytest.raises(ValueError, match="SINGLE_PROCESS"):
        relay_module.start_model_relay_from_env()
    monkeypatch.setenv("WEB_CONCURRENCY", "1")
    monkeypatch.setenv("AUTOMATION_MODEL_RELAY_TOKEN", "short")
    with pytest.raises(ValueError, match="STRONG_TOKEN"):
        relay_module.start_model_relay_from_env()


def test_second_port_collision_preserves_existing_listener_and_closes_first(relay):
    with socket.socket() as occupied:
        occupied.bind(("127.0.0.1", 0))
        occupied.listen()
        with pytest.raises(ValueError, match="PORT_UNAVAILABLE"):
            relay.start({"new": 0, "old": occupied.getsockname()[1]})
        assert relay.servers == []
        assert occupied.fileno() >= 0


@pytest.mark.parametrize("headers,query", [({}, ""),
    ({"Authorization": "Bearer wrong"}, ""),
    ({**HEADERS, "Origin": "https://browser.example.test"}, ""),
    ({**HEADERS, "Cookie": "session=private-marker"}, ""),
    (HEADERS, "?token=private-marker")])
def test_public_auth_blocks_browser_cookie_query_and_wrong_token(relay, headers, query):
    client = public_client(relay)
    response = client.get(PREFIX+"/health"+query, headers=headers)
    assert response.status_code == 401
    assert "private-marker" not in response.text
    assert client.post("/v1/chat/completions", headers={"X-Forwarded-For": "127.0.0.1"},
                       json=request_body()).status_code == 404


@pytest.mark.parametrize("change", [
    {"model": "unapproved-model"}, {"url": "https://elsewhere.example.test"}, {"stream": True},
    {"headers": {"Cookie": "private-marker"}}, {"seed": 215}, {"max_tokens": 513},
    {"temperature": float("nan")}, {"add_special_tokens": True},
    {"chat_template_kwargs": {"enable_thinking": True}}, {"messages": [{"role": "tool", "content": "x"}]},
    {"messages": [{"role": [], "content": "x"}]},
])
def test_request_allowlist_rejects_non_model_capabilities(change):
    with pytest.raises(relay_module.RelayError):
        relay_module.validate_request("/v1/chat/completions", {**request_body(), **change})


def test_json_and_body_limits_are_before_queue(relay):
    for raw in (b'{"model":"a","model":"b"}', b'{"value":NaN}'):
        with pytest.raises(relay_module.RelayError):
            relay_module.strict_json(raw)
    huge = request_body()
    huge["messages"][0]["content"] = "x" * relay_module.MAX_REQUEST_BYTES
    with pytest.raises(relay_module.RelayError) as error:
        relay.submit("new", "/tokenize", huge)
    assert error.value.status == 413 and relay.health()["pending"] == 0
    client = public_client(relay)
    response = client.post(PREFIX+"/next", headers=HEADERS, content=b'x'*1025)
    assert response.status_code == 415
    response = client.post(PREFIX+"/next", headers={**HEADERS, "Content-Type": "application/json"}, content=b'x'*1025)
    assert response.status_code == 413


@pytest.mark.parametrize("role", ["old", "new"])
def test_real_loopback_to_authenticated_queue_result_and_exact_duplicate(relay, role, caplog):
    relay.start({"new": 0, "old": 0})
    server = next(server for server in relay.servers if server.role == role)
    client = public_client(relay)
    with ThreadPoolExecutor() as pool:
        future = pool.submit(httpx.post, f'http://127.0.0.1:{server.server_port}/tokenize', json=request_body(),
                             timeout=5, trust_env=False)
        wait_pending(relay)
        task = client.post(PREFIX+"/next", headers=HEADERS, json={"worker_id": WORKER}).json()["task"]
        assert task["role"] == role and task["request"] == request_body()
        assert client.post(PREFIX+"/next", headers=HEADERS, json={"worker_id": WORKER}).json()["task"] is None
        wrong = {**reply(task), "worker_id": "2"*32}
        assert client.post(PREFIX+"/result", headers=HEADERS, json=wrong).status_code == 409
        assert client.post(PREFIX+"/result", headers=HEADERS, json=reply(task)).json() == {
            "accepted": True, "duplicate": False}
        assert future.result().json() == {"count": 2, "max_model_len": 8192, "tokens": [1, 2]}
        assert client.post(PREFIX+"/result", headers=HEADERS, json=reply(task)).json()["duplicate"] is True
        conflict = reply(task, {"count": 1, "max_model_len": 8192, "tokens": [3]})
        assert client.post(PREFIX+"/result", headers=HEADERS, json=conflict).status_code == 409
    health = client.get(PREFIX+"/health", headers=HEADERS).json()
    assert health["pending"] == 0 and health["counts"]["completed"] == 1
    assert "private-marker" not in json.dumps(health) and "private-marker" not in repr(relay.completed)
    assert TOKEN not in caplog.text and "private-marker" not in caplog.text


def test_loopback_browser_and_bad_host_are_rejected_despite_forwarded_headers(relay):
    relay.start({"new": 0, "old": 0})
    port = relay.servers[0].server_port
    for extra in ({"Host": "attacker.example.test", "X-Forwarded-For": "127.0.0.1"},
                  {"Origin": "https://browser.example.test"}, {"Cookie": "private-marker"}):
        response = httpx.post(f'http://127.0.0.1:{port}/tokenize', headers=extra, json=request_body(), trust_env=False)
        assert response.status_code == 403
    assert relay.health()["counts"] == {}


def test_loopback_reject_consumes_delayed_small_body_without_connection_reset(relay):
    relay.start({"new": 0, "old": 0})
    port = relay.servers[0].server_port
    body = json.dumps(request_body()).encode()
    with socket.create_connection(("127.0.0.1", port), timeout=3) as client:
        client.sendall((f"POST /tokenize HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                        "Origin: https://browser.example.test\r\nContent-Type: application/json\r\n"
                        f"Content-Length: {len(body)}\r\n\r\n").encode())
        time.sleep(.03)
        client.sendall(body)
        response = client.makefile("rb").read()
    assert b"403 Forbidden" in response and b"RELAY_LOCAL_ONLY" in response
    assert relay.health()["counts"] == {}


def test_loopback_reject_body_drain_has_absolute_deadline(relay):
    relay.start({"new": 0, "old": 0})
    port = relay.servers[0].server_port
    with socket.create_connection(("127.0.0.1", port), timeout=3) as client:
        client.sendall((f"POST /tokenize HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                        "Origin: https://browser.example.test\r\nContent-Length: 500\r\n\r\n").encode())
        started = time.monotonic()
        response = client.makefile("rb").read()
        assert time.monotonic()-started < 2.5
    assert b"403 Forbidden" in response and b"RELAY_LOCAL_ONLY" in response
    assert relay.health()["counts"] == {}


def test_four_inflight_capacity_and_shutdown_resolves_waiters(relay):
    with ThreadPoolExecutor(max_workers=4) as pool:
        tasks = [pool.submit(relay.submit, "new", "/tokenize", request_body()) for _ in range(4)]
        wait_pending(relay, 4)
        with pytest.raises(relay_module.RelayError) as error:
            relay.submit("old", "/tokenize", request_body())
        assert error.value.status == 429
        relay.close()
        assert all(task.result()["status"] == 503 for task in tasks)


def test_expired_lease_is_not_reissued_or_accepted():
    relay = relay_module.ModelRelay(TOKEN, deadlines={"/tokenize": .08, "/v1/chat/completions": .08})
    with ThreadPoolExecutor() as pool:
        future = pool.submit(relay.submit, "new", "/tokenize", request_body())
        wait_pending(relay)
        task = relay.next(WORKER)
        with pytest.raises(relay_module.RelayError) as error:
            future.result()
        assert error.value.status == 504
        with pytest.raises(relay_module.RelayError, match="STALE"):
            relay.result(reply(task))
        assert relay.next(WORKER) is None and relay.health()["pending"] == 0
    relay.close()


def test_malformed_large_tokenizer_response_rejected_without_completing(relay):
    with ThreadPoolExecutor() as pool:
        future = pool.submit(relay.submit, "old", "/tokenize", request_body())
        wait_pending(relay)
        task = relay.next(WORKER)
        with pytest.raises(relay_module.RelayError):
            relay.result(reply(task, {"count": 3, "max_model_len": 8192, "tokens": [1]}))
        with pytest.raises(relay_module.RelayError) as error:
            relay.result(reply(task, {"count": 2, "max_model_len": 8192,
                                     "padding": "x" * relay_module.MAX_RESPONSE_BYTES}))
        assert error.value.status == 413
        relay.close()
        assert future.result()["status"] == 503


def task_body(role="new"):
    return {"id": "3"*32, "lease_id": "4"*32, "role": role, "route": "/tokenize",
            "expires_in_ms": 6000, "request": request_body()}


@pytest.mark.parametrize("key,value", [("role", []), ("route", {})])
def test_gpu_worker_malformed_task_types_fail_closed(key, value):
    task = task_body()
    task[key] = value
    assert worker_module.task_valid(task) is False


@pytest.mark.parametrize("port", ["", "0", "65536", "-1", "+443", "443/path", "1.2", " 443", 443, True])
def test_gpu_worker_tunnel_port_is_trusted_strict_configuration(port):
    with pytest.raises(worker_module.WorkerError, match="CONNECT_PORT_INVALID"):
        worker_module.RelayWorker(worker_module.DEFAULT_ORIGIN, TOKEN, connect_port=port)


def test_gpu_worker_tunnel_preserves_origin_host_sni_and_tls_verification():
    observed = []

    def remote(request):
        observed.append(request)
        assert str(request.url) == "https://127.0.0.1:30443"+PREFIX+"/next"
        assert request.headers["Host"] == "k15b103.p.ssafy.io:28443"
        assert request.extensions["sni_hostname"] == "k15b103.p.ssafy.io"
        assert request.headers["Authorization"] == "Bearer "+TOKEN
        assert "cookie" not in request.headers
        return httpx.Response(200, json={"task": None}, headers={"set-cookie": "private=marker"})

    worker = worker_module.RelayWorker(worker_module.DEFAULT_ORIGIN, TOKEN, connect_port="30443")
    tls = worker.public._transport._pool._ssl_context
    assert tls.check_hostname is True and tls.verify_mode == ssl.CERT_REQUIRED
    assert worker.public.follow_redirects is False and worker.public.trust_env is False
    assert worker.connect_origin == "https://127.0.0.1:30443"
    worker.public.close()
    worker.public = httpx.Client(transport=httpx.MockTransport(remote), follow_redirects=False, trust_env=False)
    assert worker.once() is False
    assert worker.once() is False
    assert len(observed) == 2 and worker.model_requests == 0
    worker.close()


def test_gpu_worker_default_connection_is_unchanged_and_tunnel_redirect_not_followed():
    assert worker_module.connection_target(worker_module.DEFAULT_ORIGIN, None) == (
        worker_module.DEFAULT_ORIGIN, {}, {})
    calls = []

    def redirect(request):
        calls.append(request)
        return httpx.Response(307, headers={"Location": "https://different.example.test/"})

    worker = worker_module.RelayWorker(worker_module.DEFAULT_ORIGIN, TOKEN, connect_port="65535",
                                      public=httpx.Client(transport=httpx.MockTransport(redirect), follow_redirects=False))
    with pytest.raises(worker_module.WorkerError, match="HTTP_ERROR"):
        worker.once()
    assert len(calls) == 1 and worker.model_requests == 0
    worker.close()


@pytest.mark.parametrize("role,port", [("old", 8894), ("new", 8893)])
def test_gpu_worker_only_fixed_local_route_no_headers_cookies_or_duplicate_inference(role, port):
    calls, results = [], []
    local_headers = []

    def remote(request):
        assert request.headers["Authorization"] == "Bearer " + TOKEN
        assert "cookie" not in request.headers
        calls.append(request.url.path)
        if request.url.path.endswith('/next'):
            return httpx.Response(200, json={"task": task_body(role)}, headers={"set-cookie": "private=marker"})
        results.append(json.loads(request.content))
        if len(results) == 1:
            raise httpx.ReadTimeout("synthetic result acknowledgement loss")
        return httpx.Response(200, json={"accepted": True, "duplicate": True})

    def local(request):
        assert str(request.url) == f'http://127.0.0.1:{port}/tokenize'
        assert json.loads(request.content) == request_body()
        local_headers.append(dict(request.headers))
        return httpx.Response(200, json={"count": 2, "max_model_len": 8192, "tokens": [1, 2]})

    worker = worker_module.RelayWorker("https://develop.example.test", TOKEN,
        public=httpx.Client(transport=httpx.MockTransport(remote)),
        local=httpx.Client(transport=httpx.MockTransport(local)), sleep=lambda _: None)
    assert worker.once() is True
    assert len(local_headers) == 1 and "authorization" not in local_headers[0] and "cookie" not in local_headers[0]
    assert results[0] == results[1] and worker.model_requests == 1 and worker.result_retries == 1
    worker.close()


@pytest.mark.parametrize("mutation", [{"role": "untrusted"}, {"route": "/admin"},
    {"url": "https://external.example.test"}, {"expires_in_ms": 999999},
    {"request": {**request_body(), "model": "other"}}])
def test_gpu_worker_rejects_untrusted_task_before_any_model_call(mutation):
    task = {**task_body(), **copy.deepcopy(mutation)}
    worker = worker_module.RelayWorker("https://develop.example.test", TOKEN,
        public=httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={"task": task}))),
        local=httpx.Client(transport=httpx.MockTransport(lambda _r: pytest.fail("unexpected model request"))))
    with pytest.raises(worker_module.WorkerError, match="TASK_INVALID"):
        worker.once()
    assert worker.model_requests == 0
    worker.close()


def test_worker_resource_limits_and_tls_origin_are_checked_independently():
    for origin in ("http://develop.example.test", "https://u:p@example.test", "https://example.test/path",
                   "https://example.test?token=secret", "https://localhost", "https://example.test:99999"):
        with pytest.raises(worker_module.WorkerError, match="HTTPS"):
            worker_module.public_origin(origin)
    for change in ({"max_tokens": 513}, {"seed": 1}, {"temperature": float('nan')},
                   {"chat_template_kwargs": {"enable_thinking": True}}):
        task = task_body()
        task["route"] = "/v1/chat/completions"
        task["request"].update(change)
        assert worker_module.task_valid(task) is False


def test_worker_recent_poll_is_not_claimed_as_model_inference(relay):
    assert relay.health()["worker_recently_seen"] is False
    assert relay.next(WORKER) is None
    assert relay.health()["worker_recently_seen"] is True
    assert relay.health()["counts"] == {}


class FakeClock:
    """작업자가 보이지 않은 시간을 기다리지 않고 만든다. 일감 기한 대기는 실제 시간으로 흐른다."""
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


def test_absent_worker_fails_at_once_instead_of_waiting_for_deadline():
    relay = relay_module.ModelRelay(TOKEN, worker_grace=.05)     # 기한은 기본값 그대로(tokenize 7초·생성 40초)
    time.sleep(.06)                                              # 시작 뒤 유예가 지나도록 작업자가 한 번도 오지 않음
    for route in ("/tokenize", "/v1/chat/completions"):
        started = time.monotonic()
        with pytest.raises(relay_module.RelayError) as error:
            relay.submit("new", route, request_body())
        assert time.monotonic()-started < 1
        # 호출 측은 200이 아니면 모델 사용 불가로 처리한다. 새 코드를 만들지 않고 기존 형태로 답한다
        assert (error.value.status, error.value.code) == (503, "MODEL_UNAVAILABLE")
    health = relay.health()
    assert health["counts"] == {"worker_unavailable": 2} and health["pending"] == 0
    assert relay.next(WORKER) is None                            # 작업자가 다시 오면 바로 받는다
    with ThreadPoolExecutor() as pool:
        future = pool.submit(relay.submit, "new", "/tokenize", request_body())
        wait_pending(relay)
        relay.result(reply(relay.next(WORKER)))
        assert future.result()["status"] == 200
    relay.close()


def test_busy_worker_that_stopped_polling_is_not_treated_as_absent():
    clock = FakeClock()
    relay = relay_module.ModelRelay(TOKEN, clock=clock)
    grace = relay_module.WORKER_GRACE_SECONDS
    assert relay.next(WORKER) is None
    with ThreadPoolExecutor() as pool:
        first = pool.submit(relay.submit, "new", "/v1/chat/completions", request_body())
        wait_pending(relay)
        leased = relay.next(WORKER)
        clock.now += grace+15                                    # 생성 중인 작업자는 그동안 가져가지 않는다
        second = pool.submit(relay.submit, "new", "/v1/chat/completions", request_body())
        wait_pending(relay, 2)                                   # 처리 중인 일감이 있으므로 뒤 요청도 받는다
        generated = {"choices": [{"message": {"content": "{}"}}]}
        relay.result(reply(leased, generated))
        assert first.result()["status"] == 200
        clock.now += grace-1                                     # 결과 전송도 작업자가 살아 있다는 표시다
        relay.result(reply(relay.next(WORKER), generated))
        assert second.result()["status"] == 200
    clock.now += grace
    with pytest.raises(relay_module.RelayError) as error:        # 일감도 없고 유예도 지나면 꺼진 것으로 본다
        relay.submit("new", "/tokenize", request_body())
    assert (error.value.status, error.value.code) == (503, "MODEL_UNAVAILABLE")
    assert relay.health()["counts"]["worker_unavailable"] == 1
    relay.close()


def test_worker_returning_from_expired_lease_keeps_grace_but_unleased_expiry_does_not():
    clock = FakeClock()
    relay = relay_module.ModelRelay(TOKEN, clock=clock, deadlines={"/tokenize": .5, "/v1/chat/completions": .5})
    grace = relay_module.WORKER_GRACE_SECONDS
    assert relay.next(WORKER) is None
    with ThreadPoolExecutor() as pool:
        leased = pool.submit(relay.submit, "new", "/v1/chat/completions", request_body())
        wait_pending(relay)
        assert relay.next(WORKER)["route"] == "/v1/chat/completions"
        clock.now += grace+19                                    # 기한까지 생성하다 결과를 못 낸 작업자
        with pytest.raises(relay_module.RelayError, match="DEADLINE"):
            leased.result()
        clock.now += grace-1                                     # 거절된 결과 전송·오류 대기 뒤 돌아올 시간
        queued = pool.submit(relay.submit, "new", "/tokenize", request_body())
        wait_pending(relay)
        with pytest.raises(relay_module.RelayError, match="DEADLINE"):
            queued.result()                                      # 아무도 가져가지 않은 일감은 작업자 표시가 아니다
    clock.now += 1
    with pytest.raises(relay_module.RelayError, match="MODEL_UNAVAILABLE"):
        relay.submit("new", "/tokenize", request_body())
    relay.close()


def test_worker_never_follows_public_redirect_or_sends_token_to_local_on_failure():
    worker = worker_module.RelayWorker("https://develop.example.test", TOKEN,
        public=httpx.Client(transport=httpx.MockTransport(lambda _r: httpx.Response(307,
            headers={"location": "https://other.example.test"})), follow_redirects=False),
        local=httpx.Client(transport=httpx.MockTransport(lambda _r: pytest.fail("unexpected model request"))))
    with pytest.raises(worker_module.WorkerError, match="HTTP_ERROR"):
        worker.once()
    assert worker.model_requests == 0
    worker.close()
