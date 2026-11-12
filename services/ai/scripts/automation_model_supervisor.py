"""Supervise the two operator-approved, local vLLM servers; never train or adopt PIDs.

Linux operator usage (run as the GPU allocation owner, not root):
  python automation_model_supervisor.py config.json --state-dir NEW_DIR --verify-only
  python automation_model_supervisor.py config.json --state-dir OTHER_NEW_DIR --run
  touch OTHER_NEW_DIR/stop.request   # or send SIGTERM/SIGINT to this supervisor

The private, deployment-local JSON has exactly version and models:
  {"version":"automation-model-supervisor.v1","models":{
    "old":{"cmd":["/absolute/python","-m","vllm.entrypoints.openai.api_server", ...],
           "identity":{"model_ref":"operator-release-id","model_path":"/absolute/model"},
           "files":{"config.json":"<sha256>","model.safetensors":"<sha256>", ...}},
    "new":{...}}}
Use the already validated argv, not a shell command. Each model's files must cover
every regular file under its local directory. No symlinks or downloaded models.
Required argv: --model matching model_path, --host 127.0.0.1, --port 8894 (old)
 or 8893 (new), --served-model-name jobis-dom4b, --max-model-len 8192 (new: 16384 also allowed),
--gpu-memory-utilization 0.10. Additional vLLM flags remain operator-controlled.

--verify-only checks configuration/file identity and writes identity-proof.json;
it performs no GPU, HTTP, or subprocess calls. --run first requires 31 GiB free
on Device 0, starts the models sequentially, then runs until explicitly stopped
or a model/memory/health check fails. The combined owned allocation cap is 30 GiB.
No test TTL, automatic restart, relay, SSH, site requests, or model inference.
ready.json is supervisor readiness only, not product authorization. Logs/proofs
are local operator artifacts and must not be committed with weights or secrets.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

VERSION = "automation-model-supervisor.v1"
PORTS = {"old": 8894, "new": 8893}
LIMIT_MIB = 30720
START_FREE_MIB = 31 * 1024
SHA = re.compile(r"[0-9a-f]{64}\Z")


class SupervisorError(RuntimeError):
    pass


def require(condition, code):
    if not condition:
        raise SupervisorError(code)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def file_sha(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(4 * 1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def validate_config(config):
    require(isinstance(config, dict) and set(config) == {"version", "models"}, "CONFIG_INVALID")
    require(config["version"] == VERSION and isinstance(config["models"], dict)
            and set(config["models"]) == set(PORTS), "CONFIG_INVALID")
    for role, entry in config["models"].items():
        require(isinstance(entry, dict) and set(entry) == {"cmd", "identity", "files"}, "MODEL_CONFIG_INVALID")
        identity = entry["identity"]
        require(isinstance(identity, dict) and set(identity) == {"model_ref", "model_path"}, "IDENTITY_INVALID")
        require(isinstance(identity["model_ref"], str) and re.fullmatch(r"[A-Za-z0-9._-]{1,160}",
                identity["model_ref"]), "IDENTITY_INVALID")
        model = identity["model_path"]
        require(isinstance(model, str) and Path(model).is_absolute(), "MODEL_PATH_INVALID")
        cmd = entry["cmd"]
        require(isinstance(cmd, list) and 3 < len(cmd) <= 100 and all(isinstance(x, str) and x
                and "\x00" not in x and "\n" not in x for x in cmd), "COMMAND_INVALID")
        require(Path(cmd[0]).is_absolute() and cmd[1:3] == ["-m", "vllm.entrypoints.openai.api_server"],
                "COMMAND_ENTRYPOINT_INVALID")
        options = {}
        for i, token in enumerate(cmd[3:], 3):
            if not token.startswith("--"):
                continue
            key = token.split("=", 1)[0].replace("_", "-")
            require(key not in options, "COMMAND_DUPLICATE_OPTION")
            if "=" in token:
                value = token.split("=", 1)[1]
            else:
                value = cmd[i + 1] if i + 1 < len(cmd) and not cmd[i + 1].startswith("--") else None
            options[key] = value
        fixed = {"--model": model, "--host": "127.0.0.1", "--port": str(PORTS[role]),
                 "--served-model-name": "jobis-dom4b",
                 "--gpu-memory-utilization": "0.10"}
        require(all(options.get(k) == v for k, v in fixed.items()), "COMMAND_BOUNDARY_INVALID")
        # 실제 승인 자료 100항목의 입력 8,895토큰을 자르지 않는다. 메모리·프로세스 경계는 유지한다.
        require(options.get("--max-model-len") in ({"8192", "16384"} if role == "new" else {"8192"}),
                "COMMAND_BOUNDARY_INVALID")
        require(not any(k in options for k in ("--config", "--api-key", "--enable-lora")), "COMMAND_OVERRIDE_INVALID")
        for key in ("--tensor-parallel-size", "--pipeline-parallel-size", "--data-parallel-size"):
            require(key not in options or options[key] == "1", "COMMAND_DEVICE_INVALID")
        require("--tokenizer" not in options or options["--tokenizer"] == model, "TOKENIZER_PATH_INVALID")
        files = entry["files"]
        require(isinstance(files, dict) and 1 < len(files) <= 10000
                and all(isinstance(name, str) for name in files) and "config.json" in files
                and any(name.endswith(".safetensors") for name in files), "MODEL_FILES_INVALID")
        for name, sha in files.items():
            require(isinstance(name, str) and name and "\\" not in name and not Path(name).is_absolute()
                    and all(part not in ("", ".", "..") for part in name.split("/"))
                    and isinstance(sha, str) and SHA.fullmatch(sha), "MODEL_FILES_INVALID")
    return config


def verify_models(config):
    validate_config(config)
    proofs = {}
    for role, entry in config["models"].items():
        model = Path(entry["identity"]["model_path"])
        require(model.is_dir() and not model.is_symlink(), "MODEL_DIRECTORY_INVALID")
        paths = list(model.rglob("*"))
        require(not any(path.is_symlink() for path in paths), "MODEL_SYMLINK_REJECTED")
        actual = {path.relative_to(model).as_posix() for path in paths if path.is_file()}
        require(actual == set(entry["files"]), "MODEL_FILE_SET_CHANGED")
        for name, expected in entry["files"].items():
            require(file_sha(model / name) == expected, "MODEL_FILE_CHANGED")
        proofs[role] = {"identity": entry["identity"], "files": entry["files"],
                        "commandSha256": digest(entry["cmd"]), "port": PORTS[role]}
    return {"version": VERSION, "configurationSha256": digest(config), "models": proofs,
            "trainingStarted": False, "productActivated": False}


@dataclass(frozen=True)
class ProcessIdentity:
    pid: int
    group: int
    session: int
    started: int


def proc_identity(pid):
    try:
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(") ", 1)[1].split()
        return ProcessIdentity(pid, int(fields[2]), int(fields[3]), int(fields[19]))
    except (FileNotFoundError, ProcessLookupError):
        return None


def process_table():
    rows = {}
    for path in Path("/proc").iterdir():
        if path.name.isdigit():
            row = proc_identity(int(path.name))
            if row:
                rows[row.pid] = row
    return rows


def owned_members(owner, rows):
    """A dead leader's children remain owned; a reused leader PID never does."""
    leader = rows.get(owner.pid)
    if owner.group != owner.pid or owner.session != owner.pid or leader and leader != owner:
        return set()
    return {pid for pid, row in rows.items() if row.group == owner.pid and row.session == owner.pid
            and row.started >= owner.started}


def owned_memory(owners, rows, gpu_output):
    groups = {owner.pid: owned_members(owner, rows) for owner in owners}
    totals = {str(group): 0 for group in groups}
    for line in gpu_output.splitlines():
        if not line.strip():
            continue
        require(re.fullmatch(r"\s*\d+\s*,\s*\d+\s*", line), "GPU_MEMORY_RESPONSE_INVALID")
        pid, mib = (int(item.strip()) for item in line.split(","))
        for group, members in groups.items():
            if pid in members:
                totals[str(group)] += mib
    return sum(totals.values()), totals


def nvidia(query):
    return subprocess.check_output(["nvidia-smi", "-i", "0", query, "--format=csv,noheader,nounits"],
                                   text=True, timeout=10)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise SupervisorError("MODEL_HEALTH_REDIRECT_REJECTED")


def model_ready(entry, port):
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
        with opener.open(f"http://127.0.0.1:{port}/v1/models", timeout=2) as response:
            data = response.read(1_000_001)
        require(len(data) <= 1_000_000, "MODEL_HEALTH_TOO_LARGE")
        models = json.loads(data)["data"]
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return False
    # 설정 검사와 같은 표기 규칙으로 승인한 실행 인자를 비교한다.
    context = next((token.split("=", 1)[1] if "=" in token else entry["cmd"][i + 1]
                    for i, token in enumerate(entry["cmd"])
                    if token.split("=", 1)[0].replace("_", "-") == "--max-model-len"), None)
    require(isinstance(models, list) and len(models) == 1
            and models[0].get("root") == entry["identity"]["model_path"]
            and models[0].get("id") == "jobis-dom4b" and models[0].get("max_model_len") == int(context),
            "MODEL_SERVED_IDENTITY_CHANGED")
    return True


def atomic_json(path, value):
    temporary = path.with_suffix(".next")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2))
    temporary.replace(path)


def stop_owned(children, identities):
    """Only identities captured from this invocation's Popen objects may be signalled."""
    for sig, timeout in ((signal.SIGTERM, 15), (signal.SIGKILL, 5)):
        for role, child in children.items():
            owner = identities.get(role)
            if owner and child.pid == owner.pid and owned_members(owner, process_table()):
                try:
                    os.killpg(owner.group, sig)
                except ProcessLookupError:
                    pass
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            for child in children.values():
                child.poll()  # reap own direct children, including already exited leaders
            if not any(owned_members(owner, process_table()) for owner in identities.values()):
                require(all(role in identities or child.poll() is not None for role, child in children.items()),
                        "OWN_PROCESS_STOP_UNCONFIRMED")
                return
            time.sleep(0.1)
    raise SupervisorError("OWN_PROCESS_STOP_UNCONFIRMED")


def run(config, state):
    require(sys.platform == "linux", "LINUX_REQUIRED")
    children, identities = {}, {}
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    peak = 0
    reason = "STOP_REQUESTED"

    def check():
        nonlocal peak
        if stop.is_set() or (state / "stop.request").exists():
            raise SupervisorError("STOP_REQUESTED")
        require(all(child.poll() is None for child in children.values()), "OWN_MODEL_EXITED")
        used, groups = owned_memory(identities.values(), process_table(),
                                   nvidia("--query-compute-apps=pid,used_memory"))
        peak = max(peak, used)
        atomic_json(state / "memory.json", {"currentOwnMiB": used, "peakOwnMiB": peak,
                                           "limitMiB": LIMIT_MIB, "groups": groups})
        require(used <= LIMIT_MIB, "OWN_COMBINED_MEMORY_LIMIT")

    try:
        require(not (state / "stop.request").exists(), "STOP_REQUESTED")
        supervisor = proc_identity(os.getpid())
        require(supervisor is not None, "SUPERVISOR_IDENTITY_MISSING")
        atomic_json(state / "supervisor-process.json", supervisor.__dict__)
        require(int(nvidia("--query-gpu=memory.free").strip()) >= START_FREE_MIB, "NOT_ENOUGH_FREE_MEMORY")
        for port in PORTS.values():
            with socket.socket() as probe:
                probe.bind(("127.0.0.1", port))
        for role, port in PORTS.items():
            check()
            entry = config["models"][role]
            with (state / f"{role}-serve.log").open("xb") as log:
                child = subprocess.Popen(entry["cmd"], cwd=state,
                    env={**os.environ, "CUDA_VISIBLE_DEVICES": "0", "HF_HUB_OFFLINE": "1",
                         "TRANSFORMERS_OFFLINE": "1", "PYTHONUNBUFFERED": "1"},
                    stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            children[role] = child
            owner = proc_identity(child.pid)
            require(owner and owner.group == child.pid and owner.session == child.pid, "OWN_PROCESS_IDENTITY_MISSING")
            identities[role] = owner
            atomic_json(state / f"{role}-process.json", {**owner.__dict__, "commandSha256": digest(entry["cmd"])})
            deadline = time.monotonic() + 240
            while True:
                check()
                if model_ready(entry, port):
                    break
                require(time.monotonic() < deadline, "MODEL_STARTUP_TIMEOUT")
                stop.wait(2)
        atomic_json(state / "ready.json", {"ready": True, "identityProofSha256": file_sha(state / "identity-proof.json"),
                    "supervisorProcessSha256": file_sha(state / "supervisor-process.json"),
                    "ports": PORTS, "productActivated": False, "trainingStarted": False})
        missed = {role: 0 for role in PORTS}
        while True:
            check()
            for role, port in PORTS.items():
                missed[role] = 0 if model_ready(config["models"][role], port) else missed[role] + 1
                require(missed[role] < 3, "MODEL_HEALTH_UNAVAILABLE")
            stop.wait(2)
    except (SupervisorError, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        reason = str(error) if isinstance(error, SupervisorError) else type(error).__name__
    finally:
        try:
            atomic_json(state / "ready.json", {"ready": False, "reason": reason, "productActivated": False})
        finally:
            # Even a full output disk must not prevent child cleanup.
            try:
                stop_owned(children, identities)
            except (SupervisorError, OSError):
                reason = "OWN_PROCESS_STOP_UNCONFIRMED"
            atomic_json(state / "stopped.json", {"reason": reason, "peakOwnMiB": peak,
                        "outputsPreserved": True, "productActivated": False, "trainingStarted": False})
    return 0 if reason == "STOP_REQUESTED" else 1


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("config", type=Path)
    parser.add_argument("--state-dir", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--verify-only", action="store_true")
    mode.add_argument("--run", action="store_true")
    args = parser.parse_args(argv)
    try:
        require(args.config.is_file() and args.config.stat().st_size <= 4 * 1024 * 1024, "CONFIG_INVALID")
        config = json.loads(args.config.read_text())
        proof = verify_models(config)
        # Never adopt a previous state directory or its PIDs. Restart requires a new directory.
        args.state_dir.mkdir(mode=0o700, parents=True, exist_ok=False)
        atomic_json(args.state_dir / "identity-proof.json", proof)
        if args.verify_only:
            print(json.dumps({"verified": True, "configurationSha256": proof["configurationSha256"],
                              "gpuCalls": 0, "processesStarted": 0}))
            return 0
        return run(config, args.state_dir.resolve())
    except (SupervisorError, OSError, ValueError, KeyError, TypeError) as error:
        code = str(error) if isinstance(error, SupervisorError) else type(error).__name__
        print(json.dumps({"verified": False, "error": code}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
