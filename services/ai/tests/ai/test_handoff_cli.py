"""실제 로컬 파일 검수·종료 코드·덮어쓰기 방지를 CPU로 시험한다."""

import json
import socket
import subprocess
import sys
from pathlib import Path

from handoff_fixtures import save_manifest, write_handoff

from app.ai.handoff_cli import main


def argv(root, registry, output):
    return ["--bundle", str(root), "--requests", str(registry), "--report", str(output), "--allow-synthetic"]


def test_cli_writes_private_report_and_redacted_stdout(tmp_path, case, capsys, monkeypatch):
    root, _, _, registry = write_handoff(tmp_path, [case])
    output = tmp_path / "review.json"

    def deny(*args, **kwargs):
        raise AssertionError("네트워크 금지")

    monkeypatch.setattr(socket.socket, "connect", deny)
    assert main(argv(root, registry, output)) == 0
    assert json.loads(output.read_text(encoding="utf-8"))["counts"] == {"candidate": 1}
    assert "예시연구소" not in capsys.readouterr().out


def test_cli_does_not_overwrite_any_input_or_existing_report(tmp_path, case):
    root, _, _, registry = write_handoff(tmp_path, [case])
    report = tmp_path / "exists.json"
    report.write_text("keep", encoding="utf-8")
    for target in (registry, root / "report.json", report):
        assert main(argv(root, registry, target)) == 1
    assert report.read_text(encoding="utf-8") == "keep"


def test_request_registry_inside_producer_bundle_is_not_trusted(tmp_path, case):
    root, _, _, registry = write_handoff(tmp_path, [case])
    inside = root / "requests.json"
    inside.write_bytes(registry.read_bytes())
    output = tmp_path / "review.json"
    assert main(argv(root, inside, output)) == 1
    assert json.loads(output.read_text(encoding="utf-8"))["issues"][0]["code"] == "REQUEST_REGISTRY_INSIDE_BUNDLE"


def test_invalid_file_creates_diagnostic_report_without_raw_exception(tmp_path, case, capsys):
    root, manifest, _, registry = write_handoff(tmp_path, [case])
    (root / manifest["samples"][0]["record"]["path"]).write_text("secret-do-not-print", encoding="utf-8")
    output = tmp_path / "review.json"
    assert main(argv(root, registry, output)) == 1
    assert "secret-do-not-print" not in output.read_text(encoding="utf-8") + capsys.readouterr().out


def test_missing_receipt_returns_attention_exit_code(tmp_path, case):
    root, manifest, _, registry = write_handoff(tmp_path, [case])
    manifest["samples"][0]["receipt"] = None
    save_manifest(root, manifest)
    assert main(argv(root, registry, tmp_path / "review.json")) == 2


def test_module_cli_is_executable_without_gpu_imports(tmp_path, case):
    root, _, _, registry = write_handoff(tmp_path, [case])
    command = [sys.executable, "-m", "app.ai.handoff_cli", *argv(root, registry, tmp_path / "review.json")]
    run = subprocess.run(
        command, cwd=Path(__file__).parents[2], capture_output=True, text=True, timeout=20, check=False
    )
    assert run.returncode == 0, run.stderr
    probe = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys; import app.ai.handoff_cli; assert not {'torch','vllm','transformers'} & set(sys.modules)",
        ],
        cwd=Path(__file__).parents[2],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    assert probe.returncode == 0, probe.stderr
