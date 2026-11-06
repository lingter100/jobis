"""GPU 없이 실제 Bash 진입점의 실패·재개·잠금 계약을 확인한다."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

BASH = shutil.which("bash")
if os.name == "nt":
    BASH = next((str(p) for p in (Path("C:/Program Files/Git/bin/bash.exe"),) if p.exists()), BASH)
pytestmark = pytest.mark.skipif(not BASH, reason="Bash 실행기가 필요하다")
SCRIPT = Path(__file__).parents[1] / "notebooks/posting_extract/serve_batch.sh"


@pytest.fixture
def runner(tmp_path):
    root = tmp_path / "jobis-gpu"
    root.mkdir()
    (root / "logs").mkdir()
    (root / "envs/vllm/bin").mkdir(parents=True)
    # Python과 대기는 시험 프로세스 안에서만 대체한다. 잠금 거부를 별도로 주입한다.
    (root / "envs/vllm/bin/activate").write_text(
        'python() { "$TEST_PYTHON" "$@"; }\nsleep() { :; }\n', encoding="utf-8"
    )
    (root / "gpu_wait.sh").write_text("GPU0=test-device\nwait_mem() { return 0; }\n", encoding="utf-8")
    (root / "extract_v4.py").write_text(
        'PROMPT_VERSION = "teacher-v4.4-work-conditions"\nPOSTPROCESS_VERSION = "v4.5"\n'
        'SCHEMA_VERSION = "posting-extract.v4"\n', encoding="utf-8"
    )
    (root / "build_serving_manifest.py").write_text("raise SystemExit(13)\n", encoding="utf-8")
    (root / "run_teacher.py").write_text(
        '''import json, os, sys
from pathlib import Path
args = sys.argv[1:]
path = Path("calls.jsonl")
with path.open("a", encoding="utf-8") as f:
    f.write(json.dumps(args) + "\\n")
calls = len(path.read_text().splitlines())
mode = os.environ["TEST_MODE"]
if mode == "crash": raise SystemExit(7)
out = Path(args[args.index("--out") + 1])
model = args[args.index("--model") + 1]
record = {"id": 1, "model": model, "prompt_version": "teacher-v4.4-work-conditions",
          "postprocess_version": "v4.5", "status": "ok", "finish_reason": "stop",
          "label": {"schema_version": "posting-extract.v4", "jobs": []}}
if mode == "semantic" or (mode == "resume" and calls == 1):
    record.update(status="failed", label=None)
with out.open("a", encoding="utf-8") as f: f.write(json.dumps(record) + "\\n")
''', encoding="utf-8"
    )
    output = root / "data/serving/posting_extract/20261102-v4"
    output.mkdir(parents=True)
    manifest = output / "manifest_serving.jsonl"
    manifest.write_text('{"id":1,"text":"회귀 시험"}\n', encoding="utf-8")
    script = root / "serve_batch.sh"
    script.write_bytes(SCRIPT.read_bytes())

    def run(mode="success", locked=False, model=None):
        env = dict(os.environ, HOME=tmp_path.as_posix(), TEST_PYTHON=Path(sys.executable).as_posix(),
                   TEST_MODE=mode, PYTHONUTF8="1")
        if model:
            env["SERVE_MODEL"] = model
        # Bash 함수가 flock 명령 경계에서 거부되는 상황을 재현한다.
        command = f'flock() {{ return {1 if locked else 0}; }}; export -f flock; bash serve_batch.sh 20261102'
        result = subprocess.run([BASH, "-c", command], check=False, cwd=root, env=env, capture_output=True, text=True,
                                encoding="utf-8", timeout=20)
        calls = [json.loads(line) for line in (root / "calls.jsonl").read_text().splitlines()] \
            if (root / "calls.jsonl").exists() else []
        return result, calls

    return run, output, manifest


def test_success_uses_explicit_model_context_and_preserves_manifest(runner):
    run, output, manifest = runner
    before = manifest.read_bytes()
    result, calls = run()
    assert result.returncode == 0, result.stderr
    assert len(calls) == 1
    assert calls[0][calls[0].index("--max-model-len") + 1] == "98304"  # EXP-0160
    assert calls[0][calls[0].index("--max-images") + 1] == "40"
    assert calls[0][calls[0].index("--max-tokens") + 1] == "24576"
    assert calls[0][calls[0].index("--retry-batch-size") + 1] == "64"
    assert calls[0][calls[0].index("--gpu-mem") + 1] == "0.25"
    assert manifest.read_bytes() == before
    assert len((output / "labels_serving.jsonl").read_text().splitlines()) == 1


@pytest.mark.parametrize(("mode", "expected_calls"), [("crash", 3), ("semantic", 1)])
def test_exhausted_failures_are_not_reported_as_complete(runner, mode, expected_calls):
    run, _, _ = runner
    result, calls = run(mode)
    assert result.returncode != 0
    assert len(calls) == expected_calls
    assert "전체 완료" not in result.stdout


def test_semantic_failure_is_resumed_without_discarding_attempt(runner):
    run, output, _ = runner
    result, calls = run("resume")
    assert result.returncode != 0
    assert len(calls) == 1
    # 의미 검증 실패 후의 추가 시도는 별도 명시 실행에서만 수행한다.
    result, calls = run("resume")
    assert result.returncode == 0, result.stderr
    assert len(calls) == 2
    records = [json.loads(line) for line in (output / "labels_serving.jsonl").read_text().splitlines()]
    assert [r["status"] for r in records] == ["failed", "ok"]


@pytest.mark.parametrize("original", [b'{"id":1,"status":', b'{"id":1,"status":"failed"}'])
def test_truncated_existing_output_stays_untouched(runner, original):
    run, output, _ = runner
    labels = output / "labels_serving.jsonl"
    labels.write_bytes(original)
    result, calls = run()
    assert result.returncode != 0
    assert calls == []
    assert labels.read_bytes() == original


def test_lock_rejection_does_not_run_model(runner):
    run, _, _ = runner
    result, calls = run(locked=True)
    assert result.returncode != 0
    assert calls == []


def test_manifest_build_failure_does_not_run_model(runner):
    run, _, manifest = runner
    manifest.unlink()
    result, calls = run()
    assert result.returncode != 0
    assert calls == []


def test_partial_success_does_not_claim_all_manifest_items_completed(runner):
    run, _, manifest = runner
    manifest.write_text('{"id":1}\n{"id":2}\n', encoding="utf-8")
    result, calls = run()
    assert result.returncode != 0
    assert len(calls) == 1
    assert "전체 완료" not in result.stdout


@pytest.mark.parametrize("content", ['{"id":1}\n{"id":1}\n', '{"id":1'])
def test_invalid_manifest_does_not_run_model(runner, content):
    run, _, manifest = runner
    manifest.write_text(content, encoding="utf-8")
    result, calls = run()
    assert result.returncode != 0
    assert calls == []


def test_changed_source_with_same_id_refuses_success_reuse(runner):
    run, output, manifest = runner
    result, calls = run()
    assert result.returncode == 0
    labels_before = (output / "labels_serving.jsonl").read_bytes()
    binding_before = (output / "run_binding.json").read_bytes()
    manifest.write_text('{"id":1,"text":"변경된 원문"}\n', encoding="utf-8")
    result, calls = run()
    assert result.returncode != 0
    assert len(calls) == 1
    assert (output / "labels_serving.jsonl").read_bytes() == labels_before
    assert (output / "run_binding.json").read_bytes() == binding_before


def test_existing_output_without_source_binding_is_not_adopted(runner):
    run, output, _ = runner
    labels = output / "labels_serving.jsonl"
    original = b'{"id":1,"status":"failed"}\n'
    labels.write_bytes(original)
    result, calls = run()
    assert result.returncode != 0
    assert calls == []
    assert labels.read_bytes() == original
    assert not (output / "run_binding.json").exists()


def test_changed_model_cannot_append_to_existing_run(runner):
    run, output, _ = runner
    result, calls = run()
    assert result.returncode == 0
    before = (output / "labels_serving.jsonl").read_bytes()
    result, calls = run(model="ckpt/changed/merged")
    assert result.returncode != 0
    assert len(calls) == 1
    assert (output / "labels_serving.jsonl").read_bytes() == before
