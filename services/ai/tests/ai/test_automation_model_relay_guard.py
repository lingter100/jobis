import hashlib
import importlib.util
import json
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/automation_model_relay_worker.py"
spec = importlib.util.spec_from_file_location("relay_guard_worker", SCRIPT)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


def write(path, value):
    raw = json.dumps(value).encode()
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


@pytest.fixture
def state(tmp_path):
    rows = {
        10: {"pid": 10, "group": 5, "session": 5, "started": 100},
        20: {"pid": 20, "group": 20, "session": 20, "started": 101},
        30: {"pid": 30, "group": 30, "session": 30, "started": 102},
    }
    proof = {"version": "automation-model-supervisor.v1", "configurationSha256": "c" * 64, "models": {}}
    for role, pid in (("old", 20), ("new", 30)):
        proof["models"][role] = {"identity": {"model_ref": f"test-{role}", "model_path": f"/models/{role}"},
            "commandSha256": "a" * 64, "port": 8894 if role == "old" else 8893,
            "files": {"config.json": "b" * 64, "model.safetensors": "d" * 64}}
        write(tmp_path / f"{role}-process.json", {**rows[pid], "commandSha256": "a" * 64})
    ready = {"ready": True, "ports": {"old": 8894, "new": 8893},
             "identityProofSha256": write(tmp_path / "identity-proof.json", proof),
             "supervisorProcessSha256": write(tmp_path / "supervisor-process.json", rows[10])}
    write(tmp_path / "ready.json", ready)
    return tmp_path, rows, ready


def test_pins_healthy_identity_and_rejects_process_adoption(state):
    directory, rows, _ = state
    guard = worker.ModelStateGuard(directory, rows.get)
    guard.check()
    replacement = {"pid": 40, "group": 40, "session": 40, "started": 200}
    rows[40] = replacement
    write(directory / "new-process.json", {**replacement, "commandSha256": "a" * 64})
    with pytest.raises(worker.ModelStateError):
        guard.check()


@pytest.mark.parametrize("pid", [10, 20, 30])
@pytest.mark.parametrize("change", ["dead", "reused"])
def test_supervisor_and_each_model_death_or_pid_reuse_fail_closed(state, pid, change):
    directory, rows, _ = state
    guard = worker.ModelStateGuard(directory, rows.get)
    if change == "dead":
        del rows[pid]
    else:
        rows[pid] = {**rows[pid], "started": rows[pid]["started"] + 1}
    with pytest.raises(worker.ModelStateError, match="MODEL_SUPERVISOR_STATE_INVALID"):
        guard.check()


@pytest.mark.parametrize("change", ["ready_false", "stop.request", "stopped.json", "proof", "wrong_group"])
def test_manifest_stop_and_group_mismatch_fail_closed(state, change):
    directory, rows, ready = state
    guard = worker.ModelStateGuard(directory, rows.get)
    if change == "ready_false":
        write(directory / "ready.json", {**ready, "ready": False})
    elif change == "proof":
        with (directory / "identity-proof.json").open("ab") as stream:
            stream.write(b" ")
    elif change == "wrong_group":
        rows[30] = {**rows[30], "group": 20}
    else:
        (directory / change).touch()
    with pytest.raises(worker.ModelStateError):
        guard.check()


def task():
    return {"id": "a" * 32, "lease_id": "b" * 32, "role": "new", "route": "/tokenize",
            "request": {"model": "jobis-dom4b", "messages": [{"role": "user", "content": "synthetic"}]},
            "expires_in_ms": 10000}


def test_procfs_identity_uses_starttime_and_rejects_zombie():
    fields = ["S", "1", "100", "100", *(["0"] * 15), "12345"]
    with patch.object(worker.Path, "read_text", return_value="100 (worker ) name) " + " ".join(fields)):
        assert worker.process_identity(100) == {"pid": 100, "group": 100, "session": 100, "started": 12345}
    fields[0] = "Z"
    with patch.object(worker.Path, "read_text", return_value="100 (worker) " + " ".join(fields)):
        assert worker.process_identity(100) is None


def test_checks_again_after_task_poll_before_any_model_request(state):
    directory, rows, ready = state
    model_calls = []

    def public(request):
        assert request.url.path.endswith("/next")
        write(directory / "ready.json", {**ready, "ready": False})
        return httpx.Response(200, json={"task": task()})

    def local(request):
        model_calls.append(request)
        return httpx.Response(200, json={"count": 1})

    # Replace only the procfs reader; requests use in-memory HTTPX transports.
    guard = worker.ModelStateGuard(directory, rows.get)
    with patch.object(worker, "ModelStateGuard", return_value=guard):
        relay = worker.RelayWorker("https://example.com", "x" * 43, model_state_dir=directory,
            public=httpx.Client(transport=httpx.MockTransport(public)),
            local=httpx.Client(transport=httpx.MockTransport(local)))
    try:
        with pytest.raises(worker.ModelStateError):
            relay.once()
        assert model_calls == [] and relay.model_requests == 0
    finally:
        relay.close()


def test_healthy_guard_keeps_model_token_separate_and_compatibility_optional(state):
    directory, rows, _ = state
    seen = []

    def local(request):
        seen.append(request)
        assert "authorization" not in request.headers
        assert request.url.host == "127.0.0.1" and request.url.port == 8893
        return httpx.Response(200, json={"count": 1})

    for use_guard in (False, True):
        guard = worker.ModelStateGuard(directory, rows.get)
        with patch.object(worker, "ModelStateGuard", return_value=guard):
            relay = worker.RelayWorker("https://example.com", "x" * 43,
                model_state_dir=directory if use_guard else None,
                public=httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200))),
                local=httpx.Client(transport=httpx.MockTransport(local)))
        try:
            assert relay._infer(task(), relay.monotonic() + 10)["status"] == 200
        finally:
            relay.close()
    assert len(seen) == 2
