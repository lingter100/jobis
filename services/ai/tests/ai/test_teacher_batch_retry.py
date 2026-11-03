"""묶음 재추출의 공고별 격리·차수 상한·원출력 보존을 GPU 없이 확인한다."""

import copy
import hashlib
import importlib
import json
import sys
from itertools import pairwise
from pathlib import Path
from types import SimpleNamespace

import pytest


@pytest.fixture
def runner(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parents[2] / "notebooks/posting_extract"))
    return importlib.import_module("run_teacher")


def generated(raw, finish="stop"):
    return SimpleNamespace(prompt_token_ids=[1], outputs=[
        SimpleNamespace(text=raw, finish_reason=finish, token_ids=[2, 3]),
    ])


def setup_batch():
    calls = []
    attempts = {}

    def postprocess(raw, item):
        if raw != f"valid-{item['id']}":
            raise ValueError(f"invalid-{item['id']}")
        return {"id": item["id"]}, {"checked": True}

    def chat(messages, params, **_):
        calls.append((copy.deepcopy(messages), params))
        outputs = []
        for message in messages:
            pid = message[0]["id"]
            attempts[pid] = attempts.get(pid, 0) + 1
            valid = pid == 2 or (pid == 3 and attempts[pid] == 2)
            outputs.append(generated(f"valid-{pid}" if valid else f"invalid-{pid}-attempt{attempts[pid]}"))
        return outputs

    ext = SimpleNamespace(
        postprocess=postprocess, known_ratio=lambda _: 1,
        build_repair_messages=lambda item, root, raw, error: [
            {"id": item["id"], "source": item["text"]}, {"raw": raw}, {"error": error},
        ],
    )
    pairs = [({"id": pid, "raw": f"valid-{pid}" if pid == 1 else f"initial-{pid}",
               "finish_reason": "length" if pid == 4 else "stop", "model": "team-test", "prompt_version": "test",
               "postprocess_version": "v4.5", "sampling": {"temperature": 0}},
              {"id": pid, "text": f"source-{pid}"}) for pid in range(1, 6)]
    return ext, SimpleNamespace(chat=chat), calls, pairs


def test_rounds_keep_contexts_and_history_separate_with_two_retry_limit(runner, tmp_path):
    ext, llm, calls, pairs = setup_batch()
    before = copy.deepcopy(pairs)
    params = object()
    results = list(runner.validated_batch_attempts(pairs, ext, llm, params, tmp_path, 2, 2))
    assert pairs == before
    assert [[m[0]["id"] for m in messages] for messages, _ in calls] == [[2, 3], [5], [3, 5]]
    assert all(actual is params for _, actual in calls)
    assert [(r["id"], r["attempt"]) for r in results] == [
        (1, 0), (2, 0), (3, 0), (4, 0), (5, 0), (2, 1), (3, 1), (5, 1), (3, 2), (5, 2),
    ]
    by_id = {pid: [r for r in results if r["id"] == pid] for pid in range(1, 6)}
    assert [by_id[pid][-1]["status"] for pid in range(1, 6)] == ["ok", "ok", "ok", "failed", "failed"]
    for records in by_id.values():
        for previous, current in pairwise(records):
            assert current["retry_of_raw_sha256"] == hashlib.sha256(previous["raw"].encode()).hexdigest()
            assert current["model"] == "team-test" and current["sampling"] == {"temperature": 0}
        assert all(r["model_raw_sha256"] == hashlib.sha256(r["raw"].encode()).hexdigest() for r in records)
    for messages, _ in calls:
        for message in messages:
            pid = message[0]["id"]
            assert message[0]["source"] == f"source-{pid}"
            assert message[2]["error"] == f"ValueError: invalid-{pid}"
    assert calls[-1][0][0][1]["raw"] == "invalid-3-attempt1"


def test_initial_records_are_yielded_before_any_retry_and_survive_engine_failure(runner, tmp_path):
    ext, llm, calls, pairs = setup_batch()

    def fail(*_, **__):
        raise RuntimeError("engine_failed")

    llm.chat = fail
    iterator = runner.validated_batch_attempts(pairs, ext, llm, None, tmp_path, 2, 4)
    saved = [next(iterator) for _ in pairs]
    assert len(saved) == 5 and calls == []
    assert [r["raw"] for r in saved] == [record["raw"] for record, _ in pairs]
    with pytest.raises(RuntimeError, match="engine_failed"):
        next(iterator)


@pytest.mark.parametrize("kind", ["missing", "extra", "multiple_samples"])
def test_output_count_mismatch_cannot_shift_ids(runner, tmp_path, kind):
    ext, llm, _, pairs = setup_batch()

    def mismatch(messages, *_, **__):
        result = [generated("valid-2") for _ in messages]
        if kind == "missing":
            return result[:-1]
        if kind == "extra":
            return result + [generated("valid-2")]
        result[0].outputs.append(result[0].outputs[0])
        return result

    llm.chat = mismatch
    iterator = runner.validated_batch_attempts(pairs, ext, llm, None, tmp_path, 2, 3)
    saved = [next(iterator) for _ in pairs]
    assert all(r["attempt"] == 0 for r in saved)
    with pytest.raises(ValueError, match="단일 출력"):
        next(iterator)


@pytest.mark.parametrize(("retries", "batch_size"), [(3, 2), (-1, 2), (2, 0)])
def test_invalid_limits_refuse_before_inference(runner, tmp_path, retries, batch_size):
    ext, llm, calls, pairs = setup_batch()
    with pytest.raises(ValueError, match="validation_retries"):
        list(runner.validated_batch_attempts(pairs, ext, llm, None, tmp_path, retries, batch_size))
    assert not calls


def test_batch_retry_keeps_alignment_provenance_and_uses_composed_failure_for_feedback(runner, tmp_path):
    ext, llm, calls, pairs = setup_batch()
    pairs = [pairs[1]]
    ext.align_output = lambda raw, _: (raw + "-aligned", [{"path": "example"}]) if raw.startswith("initial") else (raw, [])
    results = list(runner.validated_batch_attempts(pairs, ext, llm, None, tmp_path, 2, 4))
    first, final = results
    assert first["model_raw"] == "initial-2" and first["raw"] == "initial-2-aligned"
    assert first["raw_kind"] == "evidence_aligned" and first["evidence_repairs"]
    assert calls[0][0][0][1]["raw"] == first["raw"]
    assert final["retry_of_raw_sha256"] == hashlib.sha256(first["raw"].encode()).hexdigest()
    assert final["raw_kind"] == "model_response" and "evidence_repairs" not in final


@pytest.mark.parametrize("retry_batch_size", [1, 3])
def test_main_resume_preserves_default_serial_path_and_opt_in_batching(
    runner, tmp_path, monkeypatch, retry_batch_size,
):
    ext, llm, _, pairs = setup_batch()
    ext.MODEL_SCHEMA, ext.PROMPT_VERSION, ext.VALIDATION_RETRIES, ext.POSTPROCESS_VERSION = {}, "test", 2, "v4.5"
    ext.build_messages = lambda item, _: [{"id": item["id"], "source": item["text"], "initial": True}]
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text("\n".join(json.dumps(item) for _, item in pairs) + "\n", encoding="utf-8")
    output = tmp_path / "labels.jsonl"
    original = json.dumps({"id": 1, "status": "ok", "model": "team-test", "prompt_version": "test"}) + "\n"
    output.write_text(original, encoding="utf-8")
    repair_chat = llm.chat
    observed = []

    def chat(messages, params, **kwargs):
        if messages[0][0].get("initial"):
            observed.append([m[0]["id"] for m in messages])
            return [generated(f"initial-{m[0]['id']}") for m in messages]
        saved = [json.loads(line) for line in output.read_text(encoding="utf-8").splitlines()]
        initial_ids = {r["id"] for r in saved if r.get("attempt") == 0}
        if retry_batch_size > 1:
            assert initial_ids == {2, 3, 4, 5}
        else:
            assert len(messages) == 1 and messages[0][0]["id"] in initial_ids
        return repair_chat(messages, params, **kwargs)

    llm.chat = chat
    modules = {"test_batch_ext": ext, "torch": SimpleNamespace(cuda=SimpleNamespace(device_count=lambda: 1)),
               "vllm": SimpleNamespace(LLM=lambda **_: llm, SamplingParams=lambda **kwargs: kwargs),
               "vllm.sampling_params": SimpleNamespace(StructuredOutputsParams=lambda **kwargs: kwargs)}
    for name, module in modules.items():
        monkeypatch.setitem(sys.modules, name, module)
    arguments = ["run_teacher.py", "--manifest", str(manifest), "--out", str(output),
                 "--model", "team-test", "--extract-module", "test_batch_ext", "--batch", "5", "--no-ban-whitespace"]
    if retry_batch_size > 1:
        arguments.extend(["--retry-batch-size", str(retry_batch_size)])
    monkeypatch.setattr(sys, "argv", arguments)
    runner.main()
    assert observed == [[2, 3, 4, 5]]
    saved = [json.loads(line) for line in output.read_text(encoding="utf-8").splitlines()]
    assert saved[0] == json.loads(original)
    assert len([r for r in saved if r["id"] == 1]) == 1
    assert max(r.get("attempt", 0) for r in saved) == 2
    assert all(r["id"] in {2, 3, 4, 5} for r in saved[1:])
