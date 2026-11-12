import importlib.util
import json
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/automation_model_keepalive.py"
spec = importlib.util.spec_from_file_location("automation_model_keepalive", SCRIPT)
keepalive = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = keepalive
spec.loader.exec_module(keepalive)


class Child:
    """시험용 자식. life는 poll을 몇 번 부른 뒤 끝나는지, None이면 멈출 때까지 산다."""

    def __init__(self, argv, life=None, code=1):
        self.argv, self.life, self.code = argv, life, code
        self.returncode, self.polls, self.terminated, self.killed = None, 0, False, False

    def poll(self):
        self.polls += 1
        if self.returncode is None and self.life is not None and self.polls > self.life:
            self.returncode = self.code
        return self.returncode

    def terminate(self):
        self.terminated = True
        self.returncode = -15

    def kill(self):
        self.killed = True
        self.returncode = -9

    def wait(self, timeout=None):
        return self.returncode


class World:
    """가짜 시계와 프로세스 생성기. 감독기가 뜨면 ready.json을 만들어 준다."""

    def __init__(self, base, plan):
        self.base, self.plan, self.now, self.children, self.sleeps = base, plan, 0.0, [], []
        self.stop_after = None
        self.app = None

    def popen(self, argv, **kwargs):
        assert kwargs["start_new_session"] is True and kwargs["stdin"] == subprocess.DEVNULL
        name = "supervisor" if "automation_model_supervisor.py" in " ".join(argv) else (
            "worker" if "automation_model_relay_worker.py" in " ".join(argv) else "tunnel")
        life, code, extra = self.plan[name].pop(0) if self.plan.get(name) else (None, 0, {})
        if name == "supervisor":
            state = Path(argv[argv.index("--state-dir") + 1])
            state.mkdir(parents=True)
            if extra.get("ready", True):
                (state / "ready.json").write_text(json.dumps({"ready": True}))
            if "reason" in extra:
                (state / "stopped.json").write_text(json.dumps({"reason": extra["reason"]}))
        child = Child(argv, life, code)
        child.name = name
        self.children.append(child)
        return child

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds
        if self.stop_after is not None and len(self.sleeps) >= self.stop_after:
            self.app.stop.set()

    def named(self, name):
        return [child for child in self.children if child.name == name]


def make(tmp_path, plan, tunnel=None, stop_after=None):
    base = tmp_path / "state"
    config = {"version": keepalive.VERSION, "python": "/usr/bin/python3", "modelConfig": "/etc/models.json",
              "baseDir": str(base), **({"tunnel": tunnel} if tunnel else {})}
    world = World(base, plan)
    world.stop_after = stop_after
    app = keepalive.Keepalive(config, popen=world.popen, sleep=world.sleep, monotonic=lambda: world.now,
                              alive=lambda pid: False,
                              clock=lambda: datetime(2026, 11, 12, tzinfo=UTC))
    world.app = app
    return app, world, base


def events(base):
    return [json.loads(line) for line in (base / "keepalive.jsonl").read_text(encoding="utf-8").splitlines()]


def test_supervisor_exit_restarts_models_in_a_new_directory_and_stops_worker(tmp_path):
    app, world, base = make(tmp_path, {"supervisor": [(3, 1, {"reason": "MODEL_HEALTH_UNAVAILABLE"}), (None, 0, {})]},
                            stop_after=6)
    assert app.run() == 0
    supervisors, workers = world.named("supervisor"), world.named("worker")
    assert len(supervisors) == 2 and len(workers) == 2
    first, second = (child.argv[child.argv.index("--state-dir") + 1] for child in supervisors)
    assert first != second and workers[0].argv[-1] == first and workers[1].argv[-1] == second
    # 감독기가 끝나면 그 실행의 작업자를 멈추고, 처음 대기(30초) 뒤에 다시 시작한다.
    assert workers[0].terminated and keepalive.FIRST_WAIT in world.sleeps
    log = events(base)
    assert next(row["reason"] for row in log if row["event"] == "run_ended") == "MODEL_HEALTH_UNAVAILABLE"
    assert any(row["event"] == "restart_scheduled" and row["waitSeconds"] == keepalive.FIRST_WAIT for row in log)
    assert not (base / "keepalive.lock").exists()


def test_gpu_busy_waits_longer_and_never_starts_worker(tmp_path):
    app, world, _base = make(tmp_path, {"supervisor": [(0, 1, {"ready": False, "reason": "NOT_ENOUGH_FREE_MEMORY"}),
                                                      (0, 1, {"ready": False, "reason": "NOT_ENOUGH_FREE_MEMORY"})]},
                            stop_after=2)
    assert app.run() == 0
    assert world.named("worker") == [] and world.sleeps == [keepalive.BUSY_WAIT, keepalive.BUSY_WAIT]


def test_worker_exit_restarts_only_worker_then_whole_run_after_repeats(tmp_path):
    app, world, base = make(tmp_path, {"worker": [(1, 1, {}), (1, 1, {}), (1, 1, {})]}, stop_after=40)
    assert app.run() == 0
    first_run = [child for child in world.children[:4]]
    assert [child.name for child in first_run] == ["supervisor", "worker", "worker", "worker"]
    assert next(row["reason"] for row in events(base) if row["event"] == "run_ended") == "WORKER_REPEATED_EXIT"
    # 전체를 다시 시작할 때 감독기는 정상 종료 요청을 받고 끝난다.
    assert world.named("supervisor")[0].terminated


def test_tunnel_is_restarted_without_touching_models(tmp_path):
    app, world, base = make(tmp_path, {"tunnel": [(2, 255, {}), (None, 0, {})]},
                            tunnel=["/usr/bin/ssh", "-N", "-L", "30443:127.0.0.1:28443", "relay"], stop_after=8)
    assert app.run() == 0
    assert len(world.named("tunnel")) == 2 and len(world.named("supervisor")) == 1
    assert any(row["event"] == "tunnel_exited" for row in events(base))
    assert world.named("tunnel")[1].terminated


def test_stop_request_and_running_instance_prevent_start(tmp_path):
    app, world, base = make(tmp_path, {})
    base.mkdir()
    (base / "stop.request").touch()
    assert app.run() == 0 and world.children == []
    (base / "stop.request").unlink()
    (base / "keepalive.lock").write_text("4242")
    app.alive = lambda pid: pid == 4242
    with pytest.raises(keepalive.KeepaliveError, match="ALREADY_RUNNING"):
        app.run()
    assert world.children == []


def test_config_rejects_shell_tunnels_and_relative_paths(tmp_path):
    path = tmp_path / "keepalive.json"
    good = {"version": keepalive.VERSION, "python": str(tmp_path / "python"), "modelConfig": str(tmp_path / "m.json"),
            "baseDir": str(tmp_path / "state"), "tunnel": [str(tmp_path / "ssh"), "-N", "relay"]}
    path.write_text(json.dumps(good))
    assert keepalive.load_config(path)["tunnel"][1] == "-N"
    assert keepalive.main([str(path), "--check-config"]) == 0
    for change, code in (({"tunnel": "ssh -N relay"}, "TUNNEL_INVALID"),
                         ({"tunnel": [str(tmp_path / "ssh"), "relay"]}, "TUNNEL_INVALID"),
                         ({"tunnel": [str(tmp_path / "bash"), "-N", "-c", "x"]}, "TUNNEL_INVALID"),
                         ({"python": "python"}, "CONFIG_PATH_INVALID"),
                         ({"extra": 1}, "CONFIG_INVALID")):
        path.write_text(json.dumps({**good, **change}))
        with pytest.raises(keepalive.KeepaliveError, match=code):
            keepalive.load_config(path)
