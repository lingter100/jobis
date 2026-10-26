import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from app.ai.acceptance_cli import main
from tests.ai.acceptance_fixtures import declared_real
from tests.ai.acceptance_fixtures import test_policy as make_policy

POLICY = Path(__file__).parents[2] / "evaluation/collection/policy.json"
EXAMPLE = Path(__file__).parents[1] / "fixtures/ai/acceptance.synthetic.json"


def files(tmp_path):
    source = tmp_path / "assessment.json"
    source.write_bytes(EXAMPLE.read_bytes())
    report = tmp_path / "report.json"
    return source, report, ["--assessment", str(source), "--policy", str(POLICY), "--report", str(report)]


def test_cli_preserves_inputs_and_keeps_synthetic_proposal_out_of_adoption(tmp_path, capsys, monkeypatch):
    import socket

    def no_network(*args, **kwargs):
        raise AssertionError("네트워크 호출 금지")

    monkeypatch.setattr(socket.socket, "connect", no_network)
    source, report, argv = files(tmp_path)
    before = source.read_bytes(), POLICY.read_bytes()
    assert main(argv) == 2
    result = json.loads(report.read_text(encoding="utf-8"))
    assert result["decision"] == "blocked"
    assert result["data_kind_declared"] == "synthetic"
    assert not result["adoption_allowed"]
    assert len(result["source_policy_sha256"]) == 64
    assert before == (source.read_bytes(), POLICY.read_bytes())
    assert "synthetic/model" not in capsys.readouterr().out
    saved = report.read_bytes()
    assert main(argv) == 1
    assert report.read_bytes() == saved


def test_cli_does_not_overwrite_source_or_policy(tmp_path):
    source, report, argv = files(tmp_path)
    for path in (source, POLICY):
        original = path.read_bytes()
        assert main([*argv[:-1], str(path)]) == 1
        assert path.read_bytes() == original
    assert not report.exists()


def test_cli_frozen_test_policy_returns_manual_review_only(tmp_path):
    source, report, argv = files(tmp_path)
    source.write_text(json.dumps(declared_real()), encoding="utf-8")
    source_policy = json.loads(POLICY.read_text(encoding="utf-8"))
    fixture_policy = make_policy()
    source_policy.update(
        status="frozen",
        frozen_at=fixture_policy.frozen_at,
        runtime_acceptance=fixture_policy.runtime.model_dump(),
        test_strata_minimum_documents_nonexclusive={},
    )
    source_policy["dataset_targets_not_acquired"]["frozen_extraction_test_documents"] = 4
    path = tmp_path / "synthetic-frozen-policy.json"
    path.write_text(json.dumps(source_policy), encoding="utf-8")
    argv[argv.index("--policy") + 1] = str(path)
    assert main(argv) == 0
    result = json.loads(report.read_text(encoding="utf-8"))
    assert result["decision"] == "eligible_for_manual_review"
    assert result["adoption_allowed"] is False


@pytest.mark.parametrize("text", ['{"secret":"do-not-log"}', '{"a":1,"a":2}', '{"a":NaN}', "[]"])
def test_invalid_inputs_produce_diagnostics_without_sensitive_exception_details(tmp_path, capsys, text):
    source, report, argv = files(tmp_path)
    source.write_text(text, encoding="utf-8")
    assert main(argv) == 1
    assert json.loads(report.read_text(encoding="utf-8"))["decision"] == "invalid_input"
    output = capsys.readouterr()
    assert "do-not-log" not in output.out + output.err + report.read_text(encoding="utf-8")


def test_module_runs_in_fresh_cpu_process_without_gpu_libraries(tmp_path):
    _source, report, argv = files(tmp_path)
    script = (
        "from app.ai.acceptance_cli import main; import sys; code=main(sys.argv[1:]); "
        "assert not any(m in sys.modules for m in ('torch','vllm','transformers','fastembed')); sys.exit(code)"
    )
    run = subprocess.run(
        [sys.executable, "-c", script, *argv],
        capture_output=True,
        text=True,
        env={**os.environ, "PYTHONUTF8": "1"},
        timeout=20,
        check=False,
    )
    assert run.returncode == 2, run.stderr
    assert json.loads(report.read_text(encoding="utf-8"))["decision"] == "blocked"
