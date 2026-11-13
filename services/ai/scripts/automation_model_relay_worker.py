"""기존 GPU 모델 2개를 사용하는 외향 HTTPS 작업자. 모델/학습/브라우저를 시작하지 않는다.

서버 토큰은 AUTOMATION_MODEL_RELAY_TOKEN 환경 변수로만 받는다. 실제 배포 주소는
AUTOMATION_MODEL_RELAY_ORIGIN(기본 develop HTTPS)이며 redirect·환경 proxy·쿠키를 쓰지 않는다.
선택적 CONNECT_PORT는 미리 승인·구성된 SSH 터널의 loopback 포트이며 TLS 검증은 원래
origin 호스트를 유지한다. 작업 데이터에서는 이 포트나 TLS 설정을 받을 수 없다.
모든 작업의 role/route/model을 다시 검사하고 고정 loopback 모델만 호출한다.
운영에서는 --model-state-dir에 감독기의 새 실행 디렉터리를 지정한다. 시작·poll·각 모델
요청 직전 ready/manifest와 감독기·모델 PID 시작시각을 검증하며, 불일치하면 종료한다.
지정하지 않은 기존 수동 연결 방식은 호환을 위해 유지한다. 프로세스 채택·재시작은 하지 않는다.
"""

import argparse
import hashlib
import json
import math
import os
import re
import signal
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import httpx

PREFIX = "/api/v1/automation-model-relay"
DEFAULT_ORIGIN = "https://k15b103.p.ssafy.io:28443"
MODELS = {"new": "http://127.0.0.1:8893", "old": "http://127.0.0.1:8894"}
MODEL = "jobis-dom4b"
ROUTES = {"/tokenize", "/v1/chat/completions"}
MAX_REQUEST_BYTES = 512 * 1024
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43,128}\Z")
ID_RE = re.compile(r"[a-f0-9]{32}\Z")


class WorkerError(ValueError):
    pass


class ModelStateError(WorkerError):
    pass


def process_identity(pid):
    """Read-only Linux identity; a zombie is not an available server."""
    try:
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(") ", 1)[1].split()
        if fields[0] in {"Z", "X"}:
            return None
        return {"pid": pid, "group": int(fields[2]), "session": int(fields[3]), "started": int(fields[19])}
    except (OSError, ValueError, IndexError):
        return None


class ModelStateGuard:
    """Pin one supervisor run. Disk contents never authorize adopting another PID."""
    def __init__(self, directory, proc_reader=process_identity):
        self.directory, self.proc_reader = Path(directory), proc_reader
        self.pinned = None
        self.check()

    def _read(self, name, limit):
        with (self.directory / name).open("rb") as stream:
            raw = stream.read(limit + 1)
        if len(raw) > limit:
            raise ValueError()
        return json.loads(raw), hashlib.sha256(raw).hexdigest()

    @staticmethod
    def _identity(value, *, model):
        keys = {"pid", "group", "session", "started"}
        if not isinstance(value, dict) or set(value) != keys | ({"commandSha256"} if model else set()):
            raise ValueError()
        if any(type(value[key]) is not int or value[key] <= 0 for key in keys):
            raise ValueError()
        if model and not value["pid"] == value["group"] == value["session"]:
            raise ValueError()
        return {key: value[key] for key in keys}

    def check(self):
        try:
            if any((self.directory / name).exists() for name in ("stop.request", "stopped.json")):
                raise ValueError()
            ready, _ = self._read("ready.json", 4096)
            proof, proof_hash = self._read("identity-proof.json", 8 * 1024 * 1024)
            supervisor, supervisor_hash = self._read("supervisor-process.json", 4096)
            ports = {"old": 8894, "new": 8893}
            if (ready.get("ready") is not True or ready.get("identityProofSha256") != proof_hash
                    or ready.get("supervisorProcessSha256") != supervisor_hash or ready.get("ports") != ports
                    or proof.get("version") != "automation-model-supervisor.v1"
                    or not re.fullmatch(r"[a-f0-9]{64}", proof.get("configurationSha256", ""))
                    or set(proof.get("models", {})) != set(ports)):
                raise ValueError()
            identities = {"supervisor": self._identity(supervisor, model=False)}
            process_hashes = {}
            for role, port in ports.items():
                entry = proof["models"][role]
                identity = entry["identity"]
                process, process_hashes[role] = self._read(f"{role}-process.json", 4096)
                if (entry.get("port") != port or set(identity) != {"model_ref", "model_path"}
                        or not re.fullmatch(r"[A-Za-z0-9._-]{1,160}", identity["model_ref"])
                        or not isinstance(identity["model_path"], str) or not identity["model_path"].startswith("/")
                        or not re.fullmatch(r"[a-f0-9]{64}", entry.get("commandSha256", ""))
                        or process.get("commandSha256") != entry["commandSha256"]):
                    raise ValueError()
                identities[role] = self._identity(process, model=True)
            current = (proof_hash, supervisor_hash, process_hashes)
            if self.pinned is not None and current != self.pinned:
                raise ValueError()
            if len({identity["pid"] for identity in identities.values()}) != 3:
                raise ValueError()
            if any(self.proc_reader(identity["pid"]) != identity for identity in identities.values()):
                raise ValueError()
            # A stop published during the reads also prevents dispatch.
            latest, _ = self._read("ready.json", 4096)
            if latest != ready or any((self.directory / name).exists() for name in ("stop.request", "stopped.json")):
                raise ValueError()
            self.pinned = current
        except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError):
            raise ModelStateError("MODEL_SUPERVISOR_STATE_INVALID") from None


def public_origin(value):
    try:
        parsed = urlsplit(value)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
                or parsed.path not in {"", "/"} or parsed.query or parsed.fragment
                or parsed.hostname in {"localhost", "127.0.0.1", "::1"}
                or any(c.isspace() for c in value) or "\\" in value or parsed.port == 0):
            raise ValueError()
        return value.rstrip("/")
    except (ValueError, TypeError):
        raise WorkerError("RELAY_HTTPS_ORIGIN_REQUIRED") from None


def connection_target(origin, connect_port):
    if connect_port is None:
        return origin, {}, {}
    if (not isinstance(connect_port, str) or not re.fullmatch(r"[0-9]{1,5}", connect_port)
            or not 1 <= int(connect_port) <= 65535):
        raise WorkerError("RELAY_CONNECT_PORT_INVALID")
    configured = httpx.URL(origin)
    # 공식 HTTPX sni_hostname은 인증서 이름 검증에도 사용된다.
    # https://www.python-httpx.org/advanced/extensions/#sni_hostname
    return (f"https://127.0.0.1:{int(connect_port)}", {"Host": configured.netloc.decode("ascii")},
            {"sni_hostname": configured.raw_host.decode("ascii")})


def read_json(response, limit, *, deadline=None, monotonic=time.monotonic):
    data = bytearray()
    for chunk in response.iter_bytes():
        if deadline is not None and monotonic() >= deadline:
            raise WorkerError("MODEL_TIMEOUT")
        data.extend(chunk)
        if len(data) > limit:
            raise WorkerError("RELAY_RESPONSE_TOO_LARGE")
    try:
        def constant(_value):
            raise ValueError()
        return json.loads(data, parse_constant=constant)
    except (ValueError, UnicodeError, RecursionError):
        raise WorkerError("RELAY_RESPONSE_INVALID") from None


def task_valid(task):
    if not isinstance(task, dict) or set(task) != {"id", "lease_id", "role", "route", "request", "expires_in_ms"}:
        return False
    if (any(not isinstance(task[k], str) or not ID_RE.fullmatch(task[k]) for k in ("id", "lease_id"))
            or not isinstance(task["role"], str) or task["role"] not in MODELS
            or not isinstance(task["route"], str) or task["route"] not in ROUTES
            or type(task["expires_in_ms"]) is not int or not 0 < task["expires_in_ms"] <= 40_000):
        return False
    request = task["request"]
    if not isinstance(request, dict) or request.get("model") != MODEL:
        return False
    allowed = {"model", "messages", "add_generation_prompt", "add_special_tokens", "chat_template_kwargs"}
    allowed |= {"return_token_strs"} if task["route"] == "/tokenize" else {
        "temperature", "max_tokens", "response_format", "seed"}
    messages = request.get("messages")
    if (set(request)-allowed or not isinstance(messages, list) or not 1 <= len(messages) <= 64
            or any(not isinstance(m, dict) or set(m) != {"role", "content"}
                   or not isinstance(m["role"], str) or m["role"] not in {"system", "user", "assistant"}
                   or not isinstance(m["content"], str) for m in messages)):
        return False
    if (request.get("add_generation_prompt", True) is not True
            or request.get("add_special_tokens", False) is not False
            or request.get("chat_template_kwargs", {"enable_thinking": False}) != {"enable_thinking": False}):
        return False
    if task["route"] == "/tokenize":
        if request.get("return_token_strs", False) is not False:
            return False
    else:
        maximum, temperature = request.get("max_tokens", 128), request.get("temperature", 0)
        if (type(maximum) is not int or not 1 <= maximum <= 512
                or type(temperature) not in {int, float} or not math.isfinite(temperature) or not 0 <= temperature <= 2
                or "seed" in request and (type(request["seed"]) is not int or request["seed"] != 214)):
            return False
        fmt = request.get("response_format", {"type": "json_object"})
        if (not isinstance(fmt, dict) or not (fmt == {"type": "json_object"}
                or set(fmt) == {"type", "json_schema"} and fmt.get("type") == "json_schema"
                and isinstance(fmt.get("json_schema"), dict))):
            return False
    try:
        return len(json.dumps(request, ensure_ascii=False, allow_nan=False).encode()) <= MAX_REQUEST_BYTES
    except (ValueError, TypeError, RecursionError):
        return False


def failure(code, status=502):
    return {"status": status, "body": {"error": {"code": code}}}


class RelayWorker:
    def __init__(self, origin, token, *, connect_port=None, public=None, local=None,
                 sleep=time.sleep, monotonic=time.monotonic, model_state_dir=None):
        self.origin = public_origin(origin)
        if not isinstance(token, str) or not TOKEN_RE.fullmatch(token):
            raise WorkerError("RELAY_STRONG_TOKEN_REQUIRED")
        self.model_guard = ModelStateGuard(model_state_dir) if model_state_dir is not None else None
        self.connect_origin, host, self.extensions = connection_target(self.origin, connect_port)
        self.headers = {"Authorization": "Bearer " + token, **host}
        # 별도 client를 써서 공개 서버 토큰이 모델 서버에 전달되지 않게 한다.
        self.public = public or httpx.Client(verify=True, trust_env=False, follow_redirects=False, timeout=10)
        self.local = local or httpx.Client(trust_env=False, follow_redirects=False, timeout=40)
        self.worker_id, self.sleep, self.monotonic = uuid.uuid4().hex, sleep, monotonic
        self.model_requests = 0
        self.result_retries = 0

    def _public(self, suffix, payload, maximum):
        # 응답 Set-Cookie는 저장되더라도 다음 요청에 보내지 않는다.
        self.public.cookies.clear()
        with self.public.stream("POST", self.connect_origin+PREFIX+suffix, headers=self.headers,
                                extensions=self.extensions, json=payload) as response:
            if response.status_code != 200:
                if response.status_code == 409:
                    raise WorkerError("RELAY_STALE_RESULT")
                raise WorkerError("RELAY_HTTP_ERROR")
            return read_json(response, maximum)

    def _infer(self, task, deadline):
        remaining = deadline-self.monotonic()-.25
        if remaining <= .1:
            return failure("MODEL_TIMEOUT", 504)
        # Recheck after polling too: the supervisor may have stopped while a task arrived.
        if self.model_guard is not None:
            self.model_guard.check()
        self.local.cookies.clear()
        try:
            self.model_requests += 1
            # URL·headers는 요청 데이터에서 가져오지 않는다. model alias도 변경하지 않는다.
            with self.local.stream("POST", MODELS[task["role"]]+task["route"], json=task["request"],
                                   timeout=min(40, remaining)) as response:
                if response.status_code != 200:
                    return failure("MODEL_HTTP_ERROR")
                body = read_json(response, MAX_RESPONSE_BYTES, deadline=deadline-.1, monotonic=self.monotonic)
            if not isinstance(body, dict):
                return failure("MODEL_RESPONSE_INVALID")
            return {"status": 200, "body": body}
        except httpx.TimeoutException:
            return failure("MODEL_TIMEOUT", 504)
        except httpx.HTTPError:
            return failure("MODEL_UNAVAILABLE", 503)
        except WorkerError as error:
            return failure("MODEL_TIMEOUT", 504) if str(error) == "MODEL_TIMEOUT" else failure("MODEL_RESPONSE_INVALID")

    def once(self):
        if self.model_guard is not None:
            self.model_guard.check()
        received = self._public("/next", {"worker_id": self.worker_id}, MAX_REQUEST_BYTES+2048)
        if not isinstance(received, dict) or set(received) != {"task"}:
            raise WorkerError("RELAY_TASK_INVALID")
        task = received["task"]
        if task is None:
            return False
        if not task_valid(task):
            raise WorkerError("RELAY_TASK_INVALID")
        deadline = self.monotonic()+task["expires_in_ms"]/1000
        result = {"id": task["id"], "lease_id": task["lease_id"], "worker_id": self.worker_id,
                  "response": self._infer(task, deadline)}
        # 응답 유실만 같은 lease·결과로 재전송한다. 모델 추론 자체는 다시 실행하지 않는다.
        for attempt in range(3):
            try:
                accepted = self._public("/result", result, 1024)
                if not isinstance(accepted, dict) or accepted.get("accepted") is not True:
                    raise WorkerError("RELAY_ACK_INVALID")
                return True
            except (httpx.HTTPError, WorkerError) as error:
                if str(error) in {"RELAY_STALE_RESULT", "RELAY_ACK_INVALID"} or attempt == 2:
                    raise WorkerError("RELAY_RESULT_NOT_CONFIRMED") from None
                self.result_retries += 1
                self.sleep(.2*(attempt+1))
        return True

    def close(self):
        self.public.close()
        self.local.close()


def main():
    parser = argparse.ArgumentParser(description="기존 GPU 모델 외향 HTTPS 중계")
    parser.add_argument("--check-config", action="store_true", help="설정만 검사하며 네트워크를 호출하지 않음")
    parser.add_argument("--model-state-dir", type=Path, help="운영 감독기 실행 디렉터리; 매 요청 전 신원 검사")
    # 여러 사람이 동시에 자동 입력을 쓰면 요청이 함께 들어온다. 각 처리기는 따로 작업을 받아 모델을 부른다.
    # 중계 서버는 작업마다 처리기 ID로 lease를 주므로 같은 작업이 두 번 실행되지 않는다(서버 대기 상한 4).
    parser.add_argument("--concurrency", type=int, default=int(os.environ.get("AUTOMATION_MODEL_RELAY_CONCURRENCY", "1")),
                        help="동시에 처리할 작업 수(1~4)")
    args = parser.parse_args()
    if not 1 <= args.concurrency <= 4:
        parser.error("--concurrency는 1~4")
    workers = [RelayWorker(os.environ.get("AUTOMATION_MODEL_RELAY_ORIGIN", DEFAULT_ORIGIN),
                           os.environ.get("AUTOMATION_MODEL_RELAY_TOKEN", ""),
                           connect_port=os.environ.get("AUTOMATION_MODEL_RELAY_CONNECT_PORT"),
                           model_state_dir=args.model_state_dir) for _ in range(args.concurrency)]
    if args.check_config:
        for worker in workers:
            worker.close()
        print(json.dumps({"configured": True, "network_requests": 0, "models_started": 0, "concurrency": args.concurrency}))
        return
    stop = threading.Event()
    failure_box = []
    for signum in (signal.SIGINT, signal.SIGTERM):
        signal.signal(signum, lambda *_args: stop.set())
    print(json.dumps({"event": "worker_started", "models_started": 0, "concurrency": args.concurrency}), flush=True)

    def serve(worker):
        while not stop.is_set():
            try:
                if not worker.once():
                    stop.wait(.2)
            except ModelStateError as error:
                # Do not keep polling, adopt replacement models, or retry inference after this boundary fails.
                failure_box.append(error)
                stop.set()
                return
            except (httpx.HTTPError, WorkerError):
                # 응답/URL/키/입력 원문을 로그에 기록하지 않는다.
                print(json.dumps({"event": "relay_wait", "code": "CONNECTION_OR_TASK_UNAVAILABLE"}), flush=True)
                stop.wait(2)

    threads = [threading.Thread(target=serve, args=(worker,), daemon=True) for worker in workers]
    try:
        for thread in threads:
            thread.start()
        while any(thread.is_alive() for thread in threads):
            for thread in threads:
                thread.join(.5)
    finally:
        stop.set()
        for thread in threads:
            thread.join(5)
        for worker in workers:
            worker.close()
        print(json.dumps({"event": "worker_stopped", "model_requests": sum(w.model_requests for w in workers),
                          "result_retries": sum(w.result_retries for w in workers)}), flush=True)
    if failure_box:
        raise failure_box[0]


if __name__ == "__main__":
    try:
        main()
    except WorkerError as error:
        print(json.dumps({"event": "configuration_failed", "code": str(error)}), flush=True)
        raise SystemExit(1) from None
