"""pilot에서 관측한 실패 유형의 합성 회귀. 원출력 자동 보정이나 GPU 실행은 하지 않는다."""

import copy
import json

import pytest

from modeling.posting_extract.audit import audit_records
from modeling.posting_extract.contract import Fact, candidate_review_reasons, validate_label
from modeling.posting_extract.teacher import generate_labels, pending, read_records


def sample():
    unknown = {"value": None, "state": "unknown", "evidence_ids": []}
    known = {"value": "개발자", "state": "known", "evidence_ids": ["e1"]}
    date = {"raw": copy.deepcopy(unknown), "precision": "unknown", "timezone": copy.deepcopy(unknown)}
    row = {"id": 1, "scope": "posting", "coverage": "partial", "blocked_reasons": [],
           "input_sha256": "synthetic", "documents": [{"id": "body", "text": "😀개발자 모집"}],
           "images": []}
    label = {"schema_version": "posting-extract.v2", "title": copy.deepcopy(known),
             "company_name": copy.deepcopy(unknown), "company_type": copy.deepcopy(unknown),
             "application_url": copy.deepcopy(unknown), "start": date, "end": copy.deepcopy(date),
             "jobs": [{"name": known, **{k: copy.deepcopy(unknown) for k in (
                 "career_level", "employment_type", "location", "headcount")},
                       "requirements": [], "preferred": []}],
             "questions": {"status": "partial", "scope": "posting", "items": []}, "issues": [],
             "evidence": [{"id": "e1", "kind": "text", "document_id": "body", "start": 1,
                           "end": 4, "quote": "개발자", "box": None}]}
    return row, label


@pytest.mark.parametrize("value,state,ids", [
    ("개발자", "unknown", ["e1"]), (None, "known", ["e1"]), ("개발자", "known", []),
    ("   ", "known", ["e1"]), ("개발자", "known", [" "]), (None, "conflicting", ["e1", "e1"]),
])
def test_fact_inconsistency_cannot_be_silently_repaired(value, state, ids):
    with pytest.raises(ValueError):
        Fact[str].model_validate({"value": value, "state": state, "evidence_ids": ids})


@pytest.mark.parametrize("value", [False, 0])
def test_false_and_zero_are_real_known_values(value):
    model = Fact[bool] if isinstance(value, bool) else Fact[int]
    assert model.model_validate({"value": value, "state": "known", "evidence_ids": ["e1"]}).value == value


@pytest.mark.parametrize("mutation,error", [
    (lambda x: x["evidence"][0].update(start=2, end=5), "invalid_text_evidence"),
    (lambda x: x["evidence"][0].update(document_id="missing"), "invalid_text_evidence"),
    (lambda x: x["jobs"][0]["name"].update(evidence_ids=["body"]), "unknown_evidence_id"),
    (lambda x: x["company_name"].update(state="not_stated"), "unread_is_not_not_stated"),
    (lambda x: x["evidence"].append(copy.deepcopy(x["evidence"][0])), "duplicate_evidence_id"),
    (lambda x: x["evidence"][0].update(quote=" "), "empty_evidence_identifier_or_quote"),
])
def test_text_and_reference_failures_preserve_original(mutation, error):
    row, label = sample()
    mutation(label)
    raw = json.dumps(label, ensure_ascii=False)
    with pytest.raises(ValueError, match=error):
        validate_label(raw, row, "stop")
    assert json.dumps(label, ensure_ascii=False) == raw


@pytest.mark.parametrize("document_id,box,start,error", [
    ("tile-0", [0, 0, 80, 20], None, None),
    ("body", [0, 0, 80, 20], None, "invalid_image_evidence"),
    ("tile-0", [0, 0, 101, 20], None, "invalid_image_box"),
    ("tile-0", [0, 0, 80, 20], 0, "image_evidence_has_text_offsets"),
])
def test_image_requires_real_tile_and_bounds(document_id, box, start, error):
    row, label = sample()
    row["images"] = [{"id": "tile-0", "width": 100, "height": 200}]
    label["evidence"][0].update(kind="image", document_id=document_id, box=box, start=start, end=None)
    raw = json.dumps(label)
    if error:
        with pytest.raises(ValueError, match=error):
            validate_label(raw, row, "stop")
    else:
        assert validate_label(raw, row, "stop") == label


@pytest.mark.parametrize("mode,reason", [("empty", "empty_jobs"), ("unknown", "jobs[0]:no_known_facts")])
def test_structurally_valid_empty_result_requires_review_and_preserves_raw(tmp_path, mode, reason):
    row, label = sample()
    if mode == "empty":
        label["jobs"] = []
    else:
        label["jobs"][0]["name"] = {"value": None, "state": "unknown", "evidence_ids": []}
    raw = json.dumps(label, ensure_ascii=False)
    path = tmp_path / "labels.jsonl"
    generate_labels([row], {}, "manifest", path, lambda _: {"raw": raw, "finish_reason": "stop"})
    record = read_records(path)[0]
    assert record["strict_valid"] and not record["usable_candidate"]
    assert record["status"] == "needs_review" and record["review_reasons"] == [reason]
    assert record["raw"] == raw and record["label"] == label
    assert record["human_review"] == "pending" and not record["training_eligible"]
    assert pending([row], {}, "manifest", [record]) == [row]


def test_known_job_passes_minimum_gate_but_does_not_prove_semantic_accuracy():
    row, label = sample()
    validated = validate_label(json.dumps(label), row, "stop")
    assert candidate_review_reasons(validated) == []


def test_invalid_response_keeps_diagnostics_without_success_flags(tmp_path):
    row, label = sample()
    label["evidence"][0]["start"] = 2
    raw = json.dumps(label)
    path = tmp_path / "labels.jsonl"
    generate_labels([row], {}, "manifest", path, lambda _: {"raw": raw, "finish_reason": "stop"})
    record = read_records(path)[0]
    assert record["status"] == "failed" and not record["strict_valid"] and not record["usable_candidate"]
    assert record["raw"] == raw and record["label"] is None
    assert "invalid_text_evidence" in record["error"]


def test_audit_uses_raw_instead_of_old_success_flags_and_does_not_mutate():
    row, label = sample()
    label["jobs"] = []
    record = {"id": 1, "raw": json.dumps(label), "finish_reason": "stop", "strict_valid": True,
              "usable_candidate": True, "label": label}
    original = copy.deepcopy(record)
    result = audit_records([row], [record])
    assert result["strict_valid"] == 1 and result["usable_candidate"] == 0
    assert record == original
    assert not result["inference_performed"] and not result["semantic_accuracy_measured"]
    for records in ([], [record, record], [{**record, "id": 2}]):
        with pytest.raises(ValueError, match="one_output_per_input"):
            audit_records([row], records)
