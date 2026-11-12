import copy
import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from unittest.mock import MagicMock, Mock, patch

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/automation_model_supervisor.py"
spec = importlib.util.spec_from_file_location("automation_model_supervisor", SCRIPT)
supervisor = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = supervisor
spec.loader.exec_module(supervisor)


@pytest.fixture(autouse=True)
def linux_signal_for_cpu_tests():
    # Windows also runs these pure CPU checks; no OS signal is sent.
    with patch.object(supervisor.signal, "SIGKILL", 9, create=True):
        yield


@pytest.fixture
def config(tmp_path):
    models = {}
    for role, port in supervisor.PORTS.items():
        model = tmp_path / role
        model.mkdir()
        content = {"config.json": b'{}', "model.safetensors": b"synthetic-weight-identity"}
        for name, data in content.items():
            (model / name).write_bytes(data)
        models[role] = {
            "identity": {"model_ref": f"synthetic-{role}", "model_path": str(model)},
            "files": {name: hashlib.sha256(data).hexdigest() for name, data in content.items()},
            "cmd": [str(Path(sys.executable).resolve()), "-m", "vllm.entrypoints.openai.api_server",
                    "--model", str(model), "--host", "127.0.0.1", "--port", str(port),
                    "--served-model-name", "jobis-dom4b", "--max-model-len", "8192",
                    "--gpu-memory-utilization", "0.10"],
        }
    return {"version": supervisor.VERSION, "models": models}


@pytest.mark.parametrize("flag,value", [
    ("--host", "0.0.0.0"), ("--port", "8893"), ("--max-model-len", "16384"),
    ("--gpu-memory-utilization", "0.9"), ("--served-model-name", "other"), ("--model", "remote/model"),
])
def test_required_runtime_boundary(config, flag, value):
    cmd = config["models"]["old"]["cmd"]
    cmd[cmd.index(flag) + 1] = value
    with pytest.raises(supervisor.SupervisorError, match="BOUNDARY"):
        supervisor.validate_config(config)


def test_new_model_context_can_grow_without_changing_gpu_budget(config):
    cmd = config["models"]["new"]["cmd"]
    cmd[cmd.index("--max-model-len") + 1] = "16384"
    assert supervisor.validate_config(config) is config
    for flag, value in [("--max-model-len", "32768"), ("--gpu-memory-utilization", "0.11")]:
        bad = copy.deepcopy(config)
        command = bad["models"]["new"]["cmd"]
        command[command.index(flag) + 1] = value
        with pytest.raises(supervisor.SupervisorError, match="BOUNDARY"):
            supervisor.validate_config(bad)


def test_duplicate_flags_config_override_and_path_escape(config):
    for extra in (["--host=0.0.0.0"], ["--config", "/other.json"], ["--tensor-parallel-size", "2"],
                  ["--gpu_memory_utilization", "0.9"]):
        bad = copy.deepcopy(config)
        bad["models"]["new"]["cmd"] += extra
        with pytest.raises(supervisor.SupervisorError):
            supervisor.validate_config(bad)
    config["models"]["old"]["files"]["../escape"] = "a" * 64
    with pytest.raises(supervisor.SupervisorError, match="MODEL_FILES_INVALID"):
        supervisor.validate_config(config)


@pytest.mark.parametrize("length,inline", [(8192, False), (16384, False), (16384, True)])
def test_served_context_must_match_the_approved_command(config, length, inline):
    entry = config["models"]["new"]
    cmd = entry["cmd"]
    index = cmd.index("--max-model-len")
    cmd[index:index + 2] = [f"--max_model_len={length}"] if inline else ["--max-model-len", str(length)]
    supervisor.validate_config(config)
    model = {"root": entry["identity"]["model_path"], "id": "jobis-dom4b", "max_model_len": length}
    response = MagicMock()
    opener = Mock()
    opener.open.return_value.__enter__ = Mock(return_value=response)
    opener.open.return_value.__exit__ = Mock(return_value=False)
    with patch.object(supervisor.urllib.request, "build_opener", return_value=opener):
        response.read.return_value = json.dumps({"data": [model]}).encode()
        assert supervisor.model_ready(entry, 8893)
        model["max_model_len"] = 32768
        response.read.return_value = json.dumps({"data": [model]}).encode()
        with pytest.raises(supervisor.SupervisorError, match="MODEL_SERVED_IDENTITY_CHANGED"):
            supervisor.model_ready(entry, 8893)


def test_verify_only_hashes_all_files_without_gpu_http_or_processes(config, tmp_path):
    path = tmp_path / "config.json"
    path.write_text(json.dumps(config))
    state = tmp_path / "proof"
    with patch.object(supervisor.subprocess, "Popen", side_effect=AssertionError("process")), \
         patch.object(supervisor, "nvidia", side_effect=AssertionError("gpu")), \
         patch.object(supervisor, "model_ready", side_effect=AssertionError("http")):
        assert supervisor.main([str(path), "--state-dir", str(state), "--verify-only"]) == 0
    proof = json.loads((state / "identity-proof.json").read_text())
    assert set(proof["models"]) == {"old", "new"}
    assert proof["productActivated"] is False
    assert supervisor.main([str(path), "--state-dir", str(state), "--verify-only"]) == 1
    model = Path(config["models"]["old"]["identity"]["model_path"])
    (model / "model.safetensors").write_bytes(b"changed")
    with pytest.raises(supervisor.SupervisorError, match="MODEL_FILE_CHANGED"):
        supervisor.verify_models(config)


def test_file_inventory_cannot_omit_a_model_file(config):
    model = Path(config["models"]["new"]["identity"]["model_path"])
    (model / "tokenizer.json").write_text("{}")
    with pytest.raises(supervisor.SupervisorError, match="MODEL_FILE_SET_CHANGED"):
        supervisor.verify_models(config)


def test_identity_handles_dead_parent_but_rejects_reused_pid_and_foreign_session():
    identity = supervisor.ProcessIdentity
    owner = identity(100, 100, 100, 20)
    child = identity(101, 100, 100, 21)
    foreign = identity(200, 200, 200, 10)
    assert supervisor.owned_members(owner, {101: child, 200: foreign}) == {101}
    assert supervisor.owned_members(owner, {100: identity(100, 100, 100, 999), 101: child}) == set()
    assert supervisor.owned_members(owner, {101: identity(101, 100, 200, 21)}) == set()
    total, groups = supervisor.owned_memory([owner], {100: owner, 101: child, 200: foreign},
                                            "100, 1000\n101, 14000\n200, 60000\n")
    assert total == 15000 and groups == {"100": 15000}
    with pytest.raises(supervisor.SupervisorError, match="GPU_MEMORY_RESPONSE_INVALID"):
        supervisor.owned_memory([owner], {}, "100, N/A")


def test_stop_only_signals_own_group_including_orphan_children():
    identity = supervisor.ProcessIdentity
    own, foreign = identity(100, 100, 100, 20), identity(200, 200, 200, 20)
    rows = {101: identity(101, 100, 100, 21), 200: foreign}
    child = Mock(pid=100)
    signals = []

    def kill(group, sig):
        signals.append((group, sig))
        rows.pop(101)

    with patch.object(supervisor, "process_table", side_effect=lambda: dict(rows)), \
         patch.object(supervisor.os, "killpg", side_effect=kill, create=True):
        supervisor.stop_owned({"old": child}, {"old": own})
    assert signals == [(100, supervisor.signal.SIGTERM)]
    assert 200 in rows
    child.poll.assert_called()


def test_stop_never_uses_previous_state_or_reused_identity():
    own = supervisor.ProcessIdentity(100, 100, 100, 20)
    reused = supervisor.ProcessIdentity(100, 100, 100, 21)
    with patch.object(supervisor, "process_table", return_value={100: reused}), \
         patch.object(supervisor.os, "killpg", create=True) as kill:
        supervisor.stop_owned({"old": Mock(pid=100)}, {"old": own})
    kill.assert_not_called()


@pytest.mark.parametrize("failure", ["OWN_MODEL_EXITED", "OWN_COMBINED_MEMORY_LIMIT"])
def test_failed_first_model_stops_owned_process_without_starting_second(config, tmp_path, failure):
    state = tmp_path / "run"
    state.mkdir()
    owner = supervisor.ProcessIdentity(100, 100, 100, 20)
    child = Mock(pid=100)
    child.poll.return_value = 1 if failure == "OWN_MODEL_EXITED" else None
    gpu = lambda query: "40000" if query == "--query-gpu=memory.free" else "100, 30721\n"
    with patch.object(supervisor.sys, "platform", "linux"), \
         patch.object(supervisor.signal, "signal"), \
         patch.object(supervisor.socket, "socket", return_value=MagicMock()), \
         patch.object(supervisor, "nvidia", side_effect=gpu), \
         patch.object(supervisor, "proc_identity", return_value=owner), \
         patch.object(supervisor, "process_table", return_value={100: owner}), \
         patch.object(supervisor.subprocess, "Popen", return_value=child) as launch, \
         patch.object(supervisor, "model_ready", side_effect=AssertionError("not ready")), \
         patch.object(supervisor, "stop_owned") as stop:
        assert supervisor.run(config, state) == 1
    assert launch.call_count == 1
    assert launch.call_args.kwargs["start_new_session"] is True
    assert launch.call_args.kwargs["env"]["CUDA_VISIBLE_DEVICES"] == "0"
    stop.assert_called_once_with({"old": child}, {"old": owner})
    assert json.loads((state / "ready.json").read_text())["ready"] is False
    assert json.loads((state / "stopped.json").read_text())["reason"] == failure


def test_preexisting_stop_request_starts_nothing(config, tmp_path):
    (tmp_path / "stop.request").touch()
    with patch.object(supervisor.sys, "platform", "linux"), \
         patch.object(supervisor.signal, "signal"), \
         patch.object(supervisor, "nvidia", side_effect=AssertionError("gpu")), \
         patch.object(supervisor.subprocess, "Popen", side_effect=AssertionError("process")), \
         patch.object(supervisor, "stop_owned"):
        assert supervisor.run(config, tmp_path) == 0
