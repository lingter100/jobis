"""GPU 없이 재추출 상한·실패 기록 보존·재검사 경계를 확인한다."""

import copy
import hashlib
import importlib
import json
from itertools import pairwise
from pathlib import Path
from types import SimpleNamespace

import pytest


@pytest.fixture
def runner(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parents[2] / "notebooks/posting_extract"))
    return importlib.import_module("run_teacher")


def output(text):
    return SimpleNamespace(prompt_token_ids=[1], outputs=[
        SimpleNamespace(text=text, finish_reason="stop", token_ids=[2, 3]),
    ])


def environment(responses):
    calls = []

    def chat(messages, params, **_):
        calls.append(messages)
        return [output(responses[len(calls) - 1])]

    def postprocess(raw, _):
        if raw != "valid":
            raise ValueError("semantic_validation:missing:benefits:line2")
        return {"value": raw}, {"checked": True}

    ext = SimpleNamespace(
        postprocess=postprocess, known_ratio=lambda _: 1,
        build_repair_messages=lambda item, root, raw, error: [
            {"role": "user", "content": item["text"]}, {"role": "assistant", "content": raw},
            {"role": "user", "content": error},
        ],
    )
    record = {"id": 1, "raw": "invalid", "finish_reason": "stop", "model": "team-test",
              "prompt_version": "test", "sampling": {"temperature": 0}}
    return ext, SimpleNamespace(chat=chat), calls, record


@pytest.mark.parametrize("retries,responses,states", [
    (0, [], ["failed"]),
    (2, ["valid"], ["failed", "ok"]),
    (2, ["invalid-again", "invalid-last"], ["failed", "failed", "failed"]),
])
def test_failed_attempts_survive_and_retry_is_bounded(runner, tmp_path, retries, responses, states):
    ext, llm, calls, record = environment(responses)
    original = copy.deepcopy(record)
    records = list(runner.validated_attempts(record, {"text": "original"}, ext, llm, None, tmp_path, retries))
    assert record == original
    assert [r["status"] for r in records] == states
    assert len(calls) == len(records) - 1
    assert records[0]["raw"] == "invalid" and records[0]["label"] is None
    assert all(r["model_raw"] == r["raw"] and r["raw_kind"] == "model_response" for r in records)
    assert all(r["model_raw_sha256"] == hashlib.sha256(r["model_raw"].encode("utf-8")).hexdigest() for r in records)
    for previous, current in pairwise(records):
        assert current["retry_of_raw_sha256"] == hashlib.sha256(previous["raw"].encode()).hexdigest()
        assert current["model"] == record["model"] and current["sampling"] == record["sampling"]


def test_valid_initial_response_never_calls_model_again(runner, tmp_path):
    ext, llm, calls, record = environment([])
    record["raw"] = "valid"
    assert len(list(runner.validated_attempts(record, {}, ext, llm, None, tmp_path, 2))) == 1
    assert calls == []


def test_engine_failure_is_not_a_semantic_repair(runner, tmp_path):
    ext, llm, calls, record = environment([])
    record.update(raw="", finish_reason="error")
    records = list(runner.validated_attempts(record, {}, ext, llm, None, tmp_path, 2))
    assert len(records) == 1 and records[0]["status"] == "failed"
    assert records[0]["error"] == "ValueError: incomplete_generation:error"
    assert calls == []


def test_repair_has_actual_source_line_and_retains_original_prompt(runner, tmp_path):
    ext = importlib.import_module("extract_v4")
    messages = ext.build_repair_messages({"text": "근무조건\n연차 제공", "source": "test", "tiles": []}, tmp_path, "original-json",
                                         "semantic_validation:missing:benefits:line2")
    assert messages[0]["content"] == ext.PROMPT
    assert messages[-2] == {"role": "assistant", "content": "original-json"}
    assert "원문 2행: 연차 제공" in messages[-1]["content"]
    assert "classification" in messages[-1]["content"]


def test_expanded_schema_owns_its_strings_and_preserves_legacy_pattern(runner):
    legacy = importlib.import_module("extract_v3")
    before = copy.deepcopy(legacy.MODEL_SCHEMA)
    ext = importlib.import_module("extract_v4")
    assert legacy.MODEL_SCHEMA == before
    old = legacy.MODEL_SCHEMA["properties"]["jobs"]["items"]["properties"]["name"]["anyOf"][0]["properties"]["value"]
    new = ext.MODEL_SCHEMA["properties"]["jobs"]["items"]["properties"]["name"]["anyOf"][0]["properties"]["value"]
    assert old == new and old is not new
    salary = ext.MODEL_SCHEMA["properties"]["jobs"]["items"]["properties"]["salary"]["anyOf"][0]["properties"]["value"]
    assert salary is not legacy.STR


def test_repair_distinguishes_present_value_with_wrong_citation(runner, tmp_path):
    ext = importlib.import_module("extract_v4")
    raw = {"jobs": [{"name": {"value": "품질관리", "state": "known", "evidence_ids": ["e1"]},
                     "benefits": [{"value": "점심식사 제공", "state": "known", "evidence_ids": ["e2"]}]}],
           "evidence": [{"id": "e1", "quote": "모집분야"}, {"id": "e2", "quote": "연차 제공"}]}
    messages = ext.build_repair_messages(
        {"text": "품질관리\n점심식사 제공", "source": "test", "tiles": []}, tmp_path,
        json.dumps(raw), "semantic_validation:missing:benefits:line2")
    feedback = messages[-1]["content"]
    assert "jobs[0].name[0]: 값은 있어도" in feedback
    assert "jobs[0].benefits[0]: 값은 있어도" in feedback
    assert "근거 후보 1행: 품질관리" in feedback and "근거 후보 2행: 점심식사 제공" in feedback


def test_alignment_is_checked_by_existing_postprocess_and_preserves_exact_model_bytes(runner, tmp_path):
    ext, llm, calls, record = environment([])
    model_raw = '{\n "benefits": {"value":"중식 제공","state":"known","evidence_ids":["wrong"]}\n}'
    aligned = json.loads(model_raw)
    aligned["benefits"]["evidence_ids"] = ["source1"]
    aligned_raw = json.dumps(aligned, ensure_ascii=False)
    repairs = [{"path": "benefits", "from": ["wrong"], "to": ["source1"]}]
    observed = []
    record["raw"] = model_raw
    original = copy.deepcopy(record)
    item = {"text": "복리후생\n중식 제공"}

    def align(raw, source):
        observed.append(("align", raw, source))
        return aligned_raw, repairs

    def postprocess(raw, source):
        observed.append(("postprocess", raw, source))
        assert raw == aligned_raw
        fact = json.loads(raw)["benefits"]
        assert fact["value"] == json.loads(model_raw)["benefits"]["value"]
        assert fact["evidence_ids"] == ["source1"]
        return {"benefits": fact}, {"existing_validation": True}

    ext.align_output, ext.postprocess = align, postprocess
    records = list(runner.validated_attempts(record, item, ext, llm, None, tmp_path, 2))
    assert record == original and calls == [] and len(records) == 1
    result = records[0]
    assert observed == [("align", model_raw, item), ("postprocess", aligned_raw, item)]
    assert result["status"] == "ok" and result["stats"] == {"existing_validation": True}
    assert result["model_raw"] == model_raw and result["raw"] == aligned_raw
    assert result["model_raw_sha256"] == hashlib.sha256(model_raw.encode("utf-8")).hexdigest()
    assert result["raw_kind"] == "evidence_aligned"
    assert result["composition_version"] == "exact-source-evidence-v1"
    assert result["evidence_repairs"] == repairs


def test_alignment_does_not_bypass_semantics_and_full_retry_clears_stale_metadata(runner, tmp_path):
    ext, llm, calls, record = environment(["valid"])
    alignments, checked = [], []
    original_postprocess = ext.postprocess

    def align(raw, _):
        alignments.append(raw)
        return ("aligned-but-invalid", [{"path": "jobs[0].duties[0]"}]) if raw == "invalid" else (raw, [])

    def postprocess(raw, item):
        checked.append(raw)
        return original_postprocess(raw, item)

    ext.align_output, ext.postprocess = align, postprocess
    records = list(runner.validated_attempts(record, {"text": "original"}, ext, llm, None, tmp_path, 2))
    assert len(records) == 2 and len(calls) == 1
    failed, final = records
    assert failed["status"] == "failed" and failed["label"] is None
    assert failed["raw"] == "aligned-but-invalid" and failed["model_raw"] == "invalid"
    assert failed["raw_kind"] == "evidence_aligned" and failed["evidence_repairs"]
    assert failed["error"] == "ValueError: semantic_validation:missing:benefits:line2"
    assert alignments == ["invalid", "valid"] and checked == ["aligned-but-invalid", "valid"]
    assert calls[0][0][-2] == {"role": "assistant", "content": failed["raw"]}
    assert calls[0][0][-1]["content"] == failed["error"]
    assert final["status"] == "ok" and final["raw"] == final["model_raw"] == "valid"
    assert final["raw_kind"] == "model_response"
    assert "evidence_repairs" not in final and "composition_version" not in final
    assert final["model_raw_sha256"] == hashlib.sha256(b"valid").hexdigest()
    assert final["retry_of_raw_sha256"] == hashlib.sha256(failed["raw"].encode()).hexdigest()
    assert failed["model_raw_sha256"] == hashlib.sha256(b"invalid").hexdigest()


@pytest.mark.parametrize("finish_reason", ["length", "error"])
def test_nonstop_generation_never_attempts_alignment_deduplication_or_validation(runner, tmp_path, finish_reason):
    ext, llm, calls, record = environment([])
    record.update(raw='{"partial":', finish_reason=finish_reason)
    executed = []

    def forbidden(*args):
        executed.append(args)
        pytest.fail("중단된 모델 응답은 정렬하거나 정상 검증하면 안 된다")

    ext.align_output = ext.deduplicate_output = ext.postprocess = forbidden
    records = list(runner.validated_attempts(record, {}, ext, llm, None, tmp_path, 2))
    assert len(records) == 1 and not executed and not calls
    result = records[0]
    assert result["status"] == "failed" and result["label"] is None
    assert result["error"] == f"ValueError: incomplete_generation:{finish_reason}"
    assert result["model_raw"] == result["raw"] == record["raw"]
    assert result["model_raw_sha256"] == hashlib.sha256(record["raw"].encode()).hexdigest()
    assert result["raw_kind"] == "model_response"
    assert "evidence_repairs" not in result and "composition_version" not in result
    assert "classification_repairs" not in result


@pytest.mark.parametrize("error", [ValueError("alignment_invalid_source"), TypeError("alignment_invalid_shape")])
def test_alignment_exception_preserves_model_response_and_never_validates_it(runner, tmp_path, error):
    ext, llm, calls, record = environment([])
    original = copy.deepcopy(record)
    postprocessed = []

    def align(*_):
        raise error

    def postprocess(*args):
        postprocessed.append(args)
        return {"should_not_pass": True}, {}

    ext.align_output, ext.postprocess = align, postprocess
    result = next(runner.validated_attempts(record, {}, ext, llm, None, tmp_path, 0))
    assert record == original and not calls and not postprocessed
    assert result["status"] == "failed" and result["label"] is None
    assert result["error"] == f"{type(error).__name__}: {error}"
    assert result["model_raw"] == result["raw"] == original["raw"]
    assert result["model_raw_sha256"] == hashlib.sha256(original["raw"].encode()).hexdigest()
    assert "stats" not in result and "known_ratio" not in result
    assert "evidence_repairs" not in result and "composition_version" not in result


@pytest.mark.parametrize("with_alignment", [False, True])
def test_deduplication_rechecks_result_and_keeps_original_model_output(runner, tmp_path, with_alignment):
    ext, llm, calls, record = environment([])
    original_data = {
        "benefits": [{"value": "중식 제공", "evidence_ids": ["meal"]},
                     {"value": "퇴직금", "evidence_ids": ["retirement"]}],
        "severance": {"value": "퇴직금", "evidence_ids": ["retirement"]},
    }
    model_raw = json.dumps(original_data, ensure_ascii=False, indent=2)
    aligned = copy.deepcopy(original_data)
    aligned["benefits"][0]["evidence_ids"] = ["source_meal"]
    aligned_raw = json.dumps(aligned, ensure_ascii=False)
    before_dedup = aligned if with_alignment else original_data
    deduplicated = {**copy.deepcopy(before_dedup), "benefits": [copy.deepcopy(before_dedup["benefits"][0])]}
    deduplicated_raw = json.dumps(deduplicated, ensure_ascii=False)
    evidence_repairs = [{"path": "benefits[0]", "to": ["source_meal"]}]
    classification_repairs = [{"path": "benefits[1]", "canonical_field": "severance"}]
    observed = []
    item = {"text": "중식 제공\n퇴직금"}
    record["raw"] = model_raw
    original_record = copy.deepcopy(record)

    def align(raw, source):
        observed.append(("align", raw, source))
        return aligned_raw, evidence_repairs

    def deduplicate(raw, source):
        observed.append(("deduplicate", raw, source))
        assert json.loads(raw) == before_dedup
        return deduplicated_raw, classification_repairs

    def postprocess(raw, source):
        observed.append(("postprocess", raw, source))
        assert json.loads(raw) == deduplicated
        return deduplicated, {"existing_validation": True}

    if with_alignment:
        ext.align_output = align
    ext.deduplicate_output, ext.postprocess = deduplicate, postprocess
    records = list(runner.validated_attempts(record, item, ext, llm, None, tmp_path, 2))
    assert record == original_record and not calls and len(records) == 1
    expected = [("deduplicate", aligned_raw if with_alignment else model_raw, item),
                ("postprocess", deduplicated_raw, item)]
    assert observed == ([("align", model_raw, item)] + expected if with_alignment else expected)
    result = records[0]
    assert result["status"] == "ok" and result["label"] == deduplicated
    assert result["model_raw"] == model_raw and result["raw"] == deduplicated_raw
    assert result["model_raw_sha256"] == hashlib.sha256(model_raw.encode()).hexdigest()
    assert result["raw_kind"] == "source_grounded"
    assert result["composition_version"] == "exact-source-repair-v1"
    assert result["classification_repairs"] == classification_repairs
    if with_alignment:
        assert result["evidence_repairs"] == evidence_repairs
    else:
        assert "evidence_repairs" not in result


def test_semantic_failure_after_dedup_retries_and_clears_both_repair_histories(runner, tmp_path):
    ext, llm, calls, record = environment(["valid"])
    observed = []
    original_postprocess = ext.postprocess

    def align(raw, _):
        observed.append(("align", raw))
        return ("aligned-invalid", [{"path": "jobs[0].duties[0]"}]) if raw == "invalid" else (raw, [])

    def deduplicate(raw, _):
        observed.append(("deduplicate", raw))
        return ("deduplicated-invalid", [{"path": "jobs[0].benefits[1]"}]) if raw != "valid" else (raw, [])

    def postprocess(raw, item):
        observed.append(("postprocess", raw))
        return original_postprocess(raw, item)

    ext.align_output, ext.deduplicate_output, ext.postprocess = align, deduplicate, postprocess
    records = list(runner.validated_attempts(record, {"text": "original"}, ext, llm, None, tmp_path, 2))
    assert len(records) == 2 and len(calls) == 1
    failed, final = records
    assert observed == [("align", "invalid"), ("deduplicate", "aligned-invalid"),
                        ("postprocess", "deduplicated-invalid"), ("align", "valid"),
                        ("deduplicate", "valid"), ("postprocess", "valid")]
    assert failed["status"] == "failed" and failed["label"] is None
    assert failed["raw"] == "deduplicated-invalid" and failed["model_raw"] == "invalid"
    assert failed["evidence_repairs"] and failed["classification_repairs"]
    assert failed["raw_kind"] == "source_grounded"
    assert failed["composition_version"] == "exact-source-repair-v1"
    assert final["status"] == "ok" and final["raw"] == final["model_raw"] == "valid"
    assert final["model_raw_sha256"] == hashlib.sha256(b"valid").hexdigest()
    assert final["retry_of_raw_sha256"] == hashlib.sha256(failed["raw"].encode()).hexdigest()
    assert final["raw_kind"] == "model_response"
    assert not {"evidence_repairs", "classification_repairs", "composition_version"}.intersection(final)


def test_deduplication_exception_does_not_publish_aligned_result(runner, tmp_path):
    ext, llm, calls, record = environment([])
    checked = []
    ext.align_output = lambda raw, item: ("aligned", [{"path": "jobs[0].duties[0]"}])

    def deduplicate(raw, _):
        assert raw == "aligned"
        raise ValueError("invalid_canonical_evidence")

    def postprocess(*args):
        checked.append(args)
        return {"incorrectly_accepted": True}, {}

    ext.deduplicate_output, ext.postprocess = deduplicate, postprocess
    result = next(runner.validated_attempts(record, {}, ext, llm, None, tmp_path, 0))
    assert not calls and not checked
    assert result["status"] == "failed" and result["label"] is None
    assert result["error"] == "ValueError: invalid_canonical_evidence"
    assert result["model_raw"] == record["raw"] == "invalid" and result["raw"] == "aligned"
    assert result["model_raw_sha256"] == hashlib.sha256(b"invalid").hexdigest()
    assert result["raw_kind"] == "evidence_aligned" and result["evidence_repairs"]
    assert "classification_repairs" not in result
