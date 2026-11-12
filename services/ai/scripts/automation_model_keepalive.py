"""GPU 모델 감독기·중계 작업자·SSH 터널이 내려가면 다시 올리는 상주 실행기.

추천·공고 분석 등 다른 GPU 작업자도 함께 지킬 수 있다(services).
감독기(automation_model_supervisor.py)와 작업자(automation_model_relay_worker.py)는 스스로
재시작하지 않는다. 이 실행기는 그 둘을 자식으로 띄우고, 어느 하나가 끝나면 정리한 뒤 새 실행
디렉터리로 다시 시작한다. 두 스크립트의 검사(여유 메모리 31GiB, 합계 30GiB, 파일 해시, 프로세스
신원)는 그대로 거친다. 직접 띄운 자식만 멈추며 다른 사용자의 프로세스나 이전 실행의 PID를
건드리거나 인수하지 않는다. 모델 추론·학습·사이트 요청은 하지 않는다.

리눅스에서 GPU 배정 소유자로 실행한다(root 아님). 토큰 등 작업자 환경 변수는 이 실행기의
환경에서 그대로 물려준다.
  nohup setsid python automation_model_keepalive.py keepalive.json >/dev/null 2>&1 &
  touch BASE_DIR/stop.request      # 멈추기. 다시 시작하려면 이 파일을 지운다.

비공개 설정(저장소에 넣지 않는다):
  {"version": "automation-model-keepalive.v1",
   "python": "/absolute/python",
   "modelConfig": "/absolute/supervisor-config.json",
   "baseDir": "/absolute/keepalive-state",
   "tunnel": ["/usr/bin/ssh", "-N", ...],        # 선택. 셸 문자열이 아니라 argv 목록
   "services": [{"name": "nl-worker", "cmd": ["/absolute/python", "nl_query_worker.py"],
                 "cwd": "/absolute/jobis-gpu", "env": {"CUDA_VISIBLE_DEVICES": "..."}}]}   # 선택. 다른 GPU 작업자

modelConfig를 빼면 자동 입력 모델 없이 tunnel과 services만 지킨다. services는 추천·공고 분석처럼
스스로 모델을 싣는 작업자를 위한 것으로, 끝나면 그 작업자만 다시 올린다. 그 작업자의 메모리 사용과
모델 검사는 작업자 자신의 책임이며 이 실행기는 살피지 않는다. 비밀 값은 env에 적지 말고 실행기의
환경 변수나 작업자의 토큰 파일로 준다. 같은 작업자를 gpu_workers.sh 등 다른 방법으로 이미 띄웠다면
여기에 넣지 않는다. 이 실행기는 직접 띄우지 않은 프로세스를 알지 못해 둘이 함께 돌게 된다.

baseDir/keepalive.jsonl 에는 시각·사건·사유 코드만 남긴다. 토큰·주소·모델 입출력은 적지 않는다.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from datetime import UTC, datetime
from pathlib import Path

VERSION = "automation-model-keepalive.v1"
SCRIPTS = Path(__file__).resolve().parent
READY_TIMEOUT = 900  # 감독기의 모델별 시작 한도(240초 × 2)보다 넉넉하게 둔다.
STABLE_SECONDS = 600  # 이만큼 돌았으면 다음 재시작 대기를 처음 값으로 되돌린다.
FIRST_WAIT, MAX_WAIT = 30, 600
# 다른 사람이 GPU를 쓰는 중이면 자주 두드리지 않는다.
BUSY_WAIT = 300
WORKER_RETRIES = 3
SERVICE_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,31}")
ENV_NAME = re.compile(r"[A-Z_][A-Z0-9_]{0,63}")
RESERVED = {"supervisor", "worker", "tunnel", "keepalive"}


class KeepaliveError(ValueError):
    pass


def require(condition, code):
    if not condition:
        raise KeepaliveError(code)


def load_config(path):
    require(path.is_file() and path.stat().st_size <= 64 * 1024, "CONFIG_INVALID")
    config = json.loads(path.read_text(encoding="utf-8"))
    require(isinstance(config, dict)
            and set(config) <= {"version", "python", "modelConfig", "baseDir", "tunnel", "services"}
            and config.get("version") == VERSION, "CONFIG_INVALID")
    for key in ("python", "baseDir") + (("modelConfig",) if config.get("modelConfig") is not None else ()):
        require(isinstance(config.get(key), str) and Path(config[key]).is_absolute(), "CONFIG_PATH_INVALID")
    services = config.get("services", [])
    require(isinstance(services, list) and len(services) <= 8, "SERVICES_INVALID")
    names = set()
    for service in services:
        require(isinstance(service, dict) and set(service) <= {"name", "cmd", "cwd", "env"}, "SERVICES_INVALID")
        name, cmd, env = service.get("name"), service.get("cmd"), service.get("env", {})
        require(isinstance(name, str) and SERVICE_NAME.fullmatch(name) and name not in RESERVED
                and name not in names, "SERVICE_NAME_INVALID")
        names.add(name)
        # 셸을 거치지 않는 argv만 받는다. 실행 파일은 절대 경로여야 한다.
        require(isinstance(cmd, list) and 1 <= len(cmd) <= 60 and all(isinstance(v, str) and v for v in cmd)
                and Path(cmd[0]).is_absolute(), "SERVICE_CMD_INVALID")
        require(service.get("cwd") is None or (isinstance(service["cwd"], str) and Path(service["cwd"]).is_absolute()),
                "SERVICE_CWD_INVALID")
        require(isinstance(env, dict) and len(env) <= 20
                and all(isinstance(k, str) and ENV_NAME.fullmatch(k) and isinstance(v, str) for k, v in env.items()),
                "SERVICE_ENV_INVALID")
    require(config.get("modelConfig") is not None or services or config.get("tunnel"), "NOTHING_TO_KEEP")
    tunnel = config.get("tunnel")
    if tunnel is not None:
        # 승인된 SSH 전달만 유지한다. 셸을 거치지 않고, 원격 명령 없이(-N) 연결만 한다.
        require(isinstance(tunnel, list) and 2 <= len(tunnel) <= 40 and all(isinstance(v, str) and v for v in tunnel)
                and Path(tunnel[0]).is_absolute() and Path(tunnel[0]).name == "ssh" and "-N" in tunnel,
                "TUNNEL_INVALID")
    return config


def pid_alive(pid):
    try:
        os.kill(pid, 0)
    except (OSError, ValueError):
        return False
    return True


class Keepalive:
    def __init__(self, config, *, popen=subprocess.Popen, sleep=None, monotonic=time.monotonic,
                 alive=pid_alive, clock=lambda: datetime.now(UTC)):
        self.config, self.base = config, Path(config["baseDir"])
        self.popen, self.monotonic, self.alive, self.clock = popen, monotonic, alive, clock
        self.stop = threading.Event()
        self.sleep = sleep or self.stop.wait
        self.tunnel = None
        self.runs = 0
        self.services = {service["name"]: {"spec": service, "child": None, "wait": FIRST_WAIT, "next": 0.0,
                                           "since": 0.0} for service in config.get("services", [])}

    # ---- 기록과 잠금 ----
    def log(self, event, **fields):
        row = {"at": self.clock().isoformat(timespec="seconds"), "event": event, **fields}
        with (self.base / "keepalive.jsonl").open("a", encoding="utf-8") as out:
            out.write(json.dumps(row, ensure_ascii=False) + "\n")

    def stopping(self):
        return self.stop.is_set() or (self.base / "stop.request").exists()

    def lock(self):
        path = self.base / "keepalive.lock"
        if path.exists():
            try:
                other = int(path.read_text().strip())
            except (OSError, ValueError):
                other = 0
            require(not (other and other != os.getpid() and self.alive(other)), "ALREADY_RUNNING")
        path.write_text(str(os.getpid()))

    # ---- 자식 프로세스 ----
    def start(self, name, argv, directory, env=None, cwd=None):
        log = (directory / f"{name}.log").open("ab")
        try:
            return self.popen(argv, cwd=cwd or directory, env={**os.environ, **(env or {})}, stdin=subprocess.DEVNULL,
                              stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        finally:
            log.close()

    @staticmethod
    def end(child, patience=30):
        """직접 띄운 자식만 멈춘다. 먼저 정상 종료를 요청하고, 기다려도 남아 있을 때만 강제로 끝낸다."""
        if child is None or child.poll() is not None:
            return
        child.terminate()
        try:
            child.wait(timeout=patience)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait(timeout=10)

    def ensure_tunnel(self):
        argv = self.config.get("tunnel")
        if not argv or (self.tunnel is not None and self.tunnel.poll() is None):
            return
        if self.tunnel is not None:
            self.log("tunnel_exited", code=self.tunnel.returncode)
        self.tunnel = self.start("tunnel", argv, self.base)
        self.log("tunnel_started")

    def ensure_services(self):
        """함께 지키는 작업자를 각각 살핀다. 끝난 작업자만 대기 뒤에 다시 올리고 다른 것은 건드리지 않는다."""
        now = self.monotonic()
        for name, slot in self.services.items():
            child = slot["child"]
            if child is not None and child.poll() is None:
                continue
            if child is not None:
                self.log("service_exited", service=name, code=child.returncode, waitSeconds=slot["wait"])
                slot["child"] = None
                if now - slot["since"] >= STABLE_SECONDS:
                    slot["wait"] = FIRST_WAIT
                slot["next"] = now + slot["wait"]
                slot["wait"] = min(slot["wait"] * 2, MAX_WAIT)
            if now >= slot["next"]:
                spec = slot["spec"]
                slot["child"] = self.start(name, spec["cmd"], self.base, spec.get("env"), spec.get("cwd"))
                slot["since"] = now
                self.log("service_started", service=name)

    def tend(self):
        self.ensure_tunnel()
        self.ensure_services()

    def pause(self, seconds):
        """다시 시작을 기다리는 동안에도 SSH 전달과 다른 작업자는 계속 살핀다."""
        if not self.services and not self.config.get("tunnel"):
            self.sleep(seconds)
            return
        until = self.monotonic() + seconds
        while not self.stopping() and self.monotonic() < until:
            self.tend()
            self.sleep(min(2, max(0.1, until - self.monotonic())))

    # ---- 한 번의 실행 ----
    def cycle(self):
        """감독기와 작업자를 한 번 띄워 끝날 때까지 지킨다. 끝난 사유 코드를 돌려준다."""
        self.runs += 1
        state = self.base / f"run-{self.clock().strftime('%Y%m%dT%H%M%SZ')}-{self.runs:04d}"
        python = self.config["python"]
        supervisor = self.start("supervisor", [python, str(SCRIPTS / "automation_model_supervisor.py"),
                                               self.config["modelConfig"], "--state-dir", str(state), "--run"],
                                self.base)
        self.log("supervisor_started", run=state.name)
        worker, worker_starts, worker_since, reason = None, 0, 0.0, "SUPERVISOR_EXITED"
        deadline = self.monotonic() + READY_TIMEOUT
        try:
            while True:
                if self.stopping():
                    reason = "STOP_REQUESTED"
                    break
                self.tend()
                if supervisor.poll() is not None:
                    reason = self.stopped_reason(state) or "SUPERVISOR_EXITED"
                    break
                if worker is None:
                    if self.ready(state):
                        worker = self.start("worker", [python, str(SCRIPTS / "automation_model_relay_worker.py"),
                                                       "--model-state-dir", str(state)], self.base)
                        worker_starts += 1
                        worker_since = self.monotonic()
                        self.log("worker_started", run=state.name)
                    elif self.monotonic() >= deadline:
                        reason = "MODEL_READY_TIMEOUT"
                        break
                elif worker.poll() is not None:
                    self.log("worker_exited", code=worker.returncode)
                    worker = None
                    # 오래 잘 돌던 작업자가 한 번 끝난 것은 반복 실패로 세지 않는다.
                    if self.monotonic() - worker_since >= STABLE_SECONDS:
                        worker_starts = 0
                    # 작업자만 끝난 경우 모델은 두고 작업자만 다시 올린다. 반복되면 전체를 다시 시작한다.
                    if worker_starts >= WORKER_RETRIES:
                        reason = "WORKER_REPEATED_EXIT"
                        break
                self.sleep(2)
        finally:
            self.end(worker)
            if supervisor.poll() is None:
                # 감독기가 자기 모델 그룹을 정리하도록 정상 종료 파일을 먼저 남긴다.
                try:
                    (state / "stop.request").touch()
                except OSError:
                    pass
                self.end(supervisor, patience=90)
        self.log("run_ended", run=state.name, reason=reason)
        return reason

    @staticmethod
    def read(path):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    def ready(self, state):
        value = self.read(state / "ready.json")
        return isinstance(value, dict) and value.get("ready") is True

    def stopped_reason(self, state):
        value = self.read(state / "stopped.json")
        reason = value.get("reason") if isinstance(value, dict) else None
        return reason if isinstance(reason, str) and reason.replace("_", "").isalnum() else None

    # ---- 반복 ----
    def run(self):
        self.base.mkdir(mode=0o700, parents=True, exist_ok=True)
        if self.stopping():
            return 0
        self.lock()
        self.log("keepalive_started")
        wait = FIRST_WAIT
        try:
            while not self.stopping():
                if self.config.get("modelConfig") is None:
                    # 자동 입력 모델 없이 SSH 전달과 다른 작업자만 지킨다.
                    self.pause(60)
                    continue
                started = self.monotonic()
                reason = self.cycle()
                if reason == "STOP_REQUESTED" or self.stopping():
                    break
                if self.monotonic() - started >= STABLE_SECONDS:
                    wait = FIRST_WAIT
                pause = BUSY_WAIT if reason == "NOT_ENOUGH_FREE_MEMORY" else wait
                self.log("restart_scheduled", reason=reason, waitSeconds=pause)
                self.pause(pause)
                if reason != "NOT_ENOUGH_FREE_MEMORY":
                    wait = min(wait * 2, MAX_WAIT)
        finally:
            for slot in self.services.values():
                self.end(slot["child"])
            self.end(self.tunnel)
            self.log("keepalive_stopped")
            try:
                (self.base / "keepalive.lock").unlink()
            except OSError:
                pass
        return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description="GPU 모델 감독기·작업자 자동 재시작")
    parser.add_argument("config", type=Path)
    parser.add_argument("--check-config", action="store_true", help="설정만 검사하며 아무것도 시작하지 않음")
    args = parser.parse_args(argv)
    try:
        config = load_config(args.config)
        if args.check_config:
            print(json.dumps({"configured": True, "processesStarted": 0}))
            return 0
        require(sys.platform == "linux", "LINUX_REQUIRED")
        keepalive = Keepalive(config)
        for signum in (signal.SIGTERM, signal.SIGINT):
            signal.signal(signum, lambda *_: keepalive.stop.set())
        return keepalive.run()
    except (KeepaliveError, OSError, ValueError) as error:
        code = str(error) if isinstance(error, KeepaliveError) else type(error).__name__
        print(json.dumps({"started": False, "error": code}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
