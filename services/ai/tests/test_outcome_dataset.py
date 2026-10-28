import copy
import hashlib
import json

import pytest

from modeling.question_navigation.contract import digest
from modeling.question_navigation.outcome_dataset import CHECKS, VERSION, EvidenceStore, build_dataset, validate_case


def sample(tmp_path):
    raw = {
        "screen": "이름\n지원 동기를 작성하세요. (최대 1,000자) *",
        "name": "PRIVATE_CANARY_PERSON",
        "saved": "PRIVATE_CANARY_PERSON",
        "save": "2026-10-28T00:00:00.000Z",
        "reopen": "2026-10-28T00:01:00.000Z",
        "read": "2026-10-28T00:01:02.000Z",
        "missing": "",
        "different": "WRONG_VALUE",
        "nonwrite": "해당 경험 없음",
        "wrong_screen": "주소",
        "not_approved": "미확인 숙련도",
    }
    file = tmp_path / "private.json"
    data = json.dumps(raw, ensure_ascii=False).encode()
    file.write_bytes(data)
    sources = {"raw": {"path": str(file), "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}}

    def ref(pointer):
        return {"source": "raw", "pointer": "/" + pointer}

    manifest = {"sources": sources, "bindings": {"profile.full_name": ref("name")}}
    case = {
        "schema_version": VERSION,
        "id": "example-01",
        "site_family": "synthetic",
        "group_id": "form-01",
        "origin": "synthetic",
        "category": "basic",
        "task": "field_mapping",
        "input": {
            "field": {"id": "name", "label": "이름", "kind": "text"},
            "materials": [{"ref": "profile.full_name", "label": "사용자 성명", "kind": "text", "status": "approved"}],
        },
        "target": {"field_id": "name", "material_ref": "profile.full_name", "decision": "fill"},
        "proof": {
            "observation": ref("screen"),
            "binding": "profile.full_name",
            "readback": ref("saved"),
            "mode": "exact",
            "level": "field_value",
            "readback_stage": "draft",
            "save_time": ref("save"),
            "reopen_time": ref("reopen"),
            "read_time": ref("read"),
        },
    }
    return manifest, case


def review(manifest, cases):
    return {
        "cases_sha256": digest(cases),
        "manifest_sha256": digest(manifest),
        "reviewer_kind": "agent",
        **dict.fromkeys(CHECKS, True),
    }


def test_export_references_and_preserves_verification_provenance(tmp_path):
    manifest, case = sample(tmp_path)
    out = tmp_path / "dataset"
    report = build_dataset(
        manifest, [case], review(manifest, [case]), {"synthetic": "train"}, out, ["PRIVATE_CANARY_PERSON"]
    )
    assert report["accepted"] == 1 and report["rejected"] == []
    row = json.loads((out / "train.jsonl").read_text(encoding="utf-8"))
    assert row["origin"] == "synthetic" and row["reviewer_kind"] == "agent"
    assert not report["human_gold"] and not report["training_executed"]
    text = json.dumps(row)
    assert "PRIVATE_CANARY_PERSON" not in text and "private.json" not in text
    assert "profile.full_name" in text and "case_sha256" in row


@pytest.mark.parametrize(
    "fault,code",
    [
        ("source_tampered", "SOURCE_HASH_MISMATCH"),
        ("unapproved", "MATERIAL_NOT_APPROVED"),
        ("wrong_field", "FIELD_NOT_GROUNDED"),
        ("wrong_target", "FIELD_ID_MISMATCH"),
        ("wrong_value", "MAPPING_READBACK_MISMATCH"),
        ("same_time", "READBACK_ORDER_INVALID"),
        ("final_write", "MAPPING_DECISION_INVALID"),
        ("private_value", "KNOWN_PRIVATE_VALUE"),
        ("future_answer", "ANSWER_IN_INPUT"),
        ("weak_photo", "MAPPING_LEVEL_INVALID"),
    ],
)
def test_rejects_forged_or_unsupported_gold(tmp_path, fault, code):
    manifest, case = sample(tmp_path)
    if fault == "source_tampered":
        manifest["sources"]["raw"]["sha256"] = "0" * 64
    elif fault == "unapproved":
        case["input"]["materials"][0]["status"] = "unverified"
    elif fault == "wrong_field":
        case["proof"]["observation"]["pointer"] = "/wrong_screen"
    elif fault == "wrong_target":
        case["target"]["field_id"] = "other"
    elif fault == "wrong_value":
        case["proof"]["readback"]["pointer"] = "/different"
    elif fault == "same_time":
        case["proof"]["reopen_time"] = case["proof"]["save_time"]
    elif fault == "final_write":
        case["target"]["decision"] = "submit"
    elif fault == "private_value":
        case["input"]["private"] = "PRIVATE_CANARY_PERSON"
    elif fault == "future_answer":
        case["input"]["outcome"] = "success"
    elif fault == "weak_photo":
        case["proof"]["level"] = "image_loaded"
    with pytest.raises(ValueError, match=code):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], ["PRIVATE_CANARY_PERSON"])


@pytest.mark.parametrize("pointer,status", [("saved", "match"), ("missing", "missing"), ("different", "mismatch")])
def test_save_result_labels_are_computed_from_readback(tmp_path, pointer, status):
    manifest, case = sample(tmp_path)
    case["task"] = "persisted_result"
    case["input"] = {"field": case["input"]["field"]}
    case["target"] = {"field_id": "name", "status": status, "level": "field_value"}
    case["proof"]["readback"]["pointer"] = "/" + pointer
    validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    case["target"]["status"] = "invented_success"
    with pytest.raises(ValueError, match="RESULT_LABEL_MISMATCH"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def test_result_receipt_is_not_a_training_example_or_future_answer(tmp_path):
    manifest, case = sample(tmp_path)
    case["task"] = "persisted_result"
    case["input"] = {"field": case["input"]["field"]}
    case["target"] = {"field_id": "name", "status": "match", "level": "field_value"}
    report = build_dataset(manifest, [case], review(manifest, [case]), {"synthetic": "train"}, tmp_path / "out")
    assert report["accepted"] == report["verification_receipts"] == 1
    assert report["training_examples"] == 0
    assert (tmp_path / "out" / "train.jsonl").read_text() == ""
    receipt = json.loads((tmp_path / "out" / "verification-receipts.jsonl").read_text())
    assert receipt["result"]["status"] == "match" and "messages" not in receipt
    case["input"]["comparison"] = {"observed_equal": True}
    with pytest.raises(ValueError, match="INPUT_SCHEMA_INVALID"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def test_same_example_with_new_id_is_rejected(tmp_path):
    manifest, case = sample(tmp_path)
    duplicate = copy.deepcopy(case)
    duplicate["id"] = "renamed"
    cases = [case, duplicate]
    report = build_dataset(manifest, cases, review(manifest, cases), {"synthetic": "train"}, tmp_path / "out")
    assert report["accepted"] == 1 and report["rejected"][0]["code"] == "DUPLICATE_EXAMPLE"


def test_readonly_input_is_not_taught_as_a_fill_action(tmp_path):
    manifest, case = sample(tmp_path)
    case["input"]["field"]["kind"] = "readonly"
    with pytest.raises(ValueError, match="ACTION_FIELD_KIND_MISMATCH"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    case["target"]["decision"] = "verify_existing"
    validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def test_questions_require_observed_prompt_limit_and_required_marker(tmp_path):
    manifest, case = sample(tmp_path)
    case["task"] = "questions"
    case["category"] = "essay"
    text = "지원 동기를 작성하세요. (최대 1,000자) *"
    case["input"] = {"text": text, "condition": "공개된 기본 지원 양식"}
    case["target"] = {
        "status": "observed",
        "questions": [
            {
                "id": "q1",
                "text": "지원 동기를 작성하세요.",
                "max_length": 1000,
                "length_unit": "character",
                "required": True,
                "count_spaces": None,
                "condition": "공개된 기본 지원 양식",
            }
        ],
    }
    start = len("이름\n")
    span = {"source": "raw", "pointer": "/screen", "start": start, "end": start + len(text)}
    case["proof"]["limits"] = {"q1": span}
    case["proof"]["required"] = {"q1": span}
    validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    case["target"]["questions"][0]["max_length"] = 2000
    with pytest.raises(ValueError, match="LIMIT_NOT_GROUNDED"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def test_rejects_stale_review_and_cross_split_group(tmp_path):
    manifest, case = sample(tmp_path)
    reviewed = review(manifest, [case])
    with pytest.raises(ValueError, match="REVIEW_STALE"):
        build_dataset(manifest, [], reviewed, {"synthetic": "train"}, tmp_path / "none")
    other = copy.deepcopy(case)
    other.update(id="example-02", site_family="other")
    cases = [case, other]
    report = build_dataset(
        manifest, cases, review(manifest, cases), {"synthetic": "train", "other": "test"}, tmp_path / "out"
    )
    assert report["accepted"] == 1 and report["rejected"] == [{"index": 1, "code": "GROUP_SPLIT_LEAK"}]


def test_nonwrite_missing_material_is_a_distinct_target(tmp_path):
    manifest, case = sample(tmp_path)
    case["input"]["materials"][0]["status"] = "unverified"
    case["target"].update(decision="needs_review", material_ref=None)
    case["proof"]["material_evidence"] = {"source": "raw", "pointer": "/not_approved"}
    validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    case["target"]["decision"] = "leave_empty"
    with pytest.raises(ValueError, match="NONWRITE_STATUS_INVALID"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def test_byte_span_source_checks_only_explicit_record(tmp_path):
    path = tmp_path / "history.jsonl"
    path.write_bytes(b'prefix\n{"value":"observed"}\nfuture\n')
    raw = b'{"value":"observed"}'
    store = EvidenceStore(
        {"row": {"path": str(path), "offset": 7, "size": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}}
    )
    assert store.read({"source": "row", "pointer": "/value"}) == "observed"
