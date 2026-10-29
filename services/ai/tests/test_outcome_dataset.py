import copy
import hashlib
import json

import pytest

from modeling.question_navigation.contract import digest
from modeling.question_navigation.outcome_dataset import (
    CHECKS,
    VERSION,
    EvidenceStore,
    build_dataset,
    comparable,
    validate_case,
    verify_question_limit,
)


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


def attachment_sample(tmp_path, task, observed=None, status="match"):
    manifest, case = sample(tmp_path)
    original = tmp_path / "original.pdf"
    data = b"%PDF-synthetic-attachment"
    original.write_bytes(data)
    sha = hashlib.sha256(data).hexdigest()
    manifest["sources"]["original"] = {
        "path": str(original), "sha256": sha, "size": len(data), "encoding": "sha256",
    }
    readback = json.dumps({"sha256": sha if observed is None else observed}).encode()
    path = tmp_path / "readback.json"
    path.write_bytes(readback)
    manifest["sources"]["readback"] = {"path": str(path), "sha256": hashlib.sha256(readback).hexdigest(), "size": len(readback)}
    ref = "files.original"
    manifest["bindings"][ref] = {"source": "original"}
    case.update(task=task, category="attachment")
    case["input"]["field"]["kind"] = "file"
    case["proof"].update(binding=ref, level="file_sha256", readback={"source": "readback", "pointer": "/sha256"})
    if task == "field_mapping":
        case["input"]["materials"] = [{"ref": ref, "label": "승인 증빙", "kind": "file", "status": "approved"}]
        case["target"].update(material_ref=ref, decision="upload")
    else:
        del case["input"]["materials"]
        case["target"] = {"field_id": "name", "status": status, "level": "file_sha256"}
    return manifest, case


@pytest.mark.parametrize("task", ["field_mapping", "persisted_result"])
def test_attachment_digest_requires_verified_whole_original(tmp_path, task):
    manifest, case = attachment_sample(tmp_path, task)
    assert validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], []) == case


@pytest.mark.parametrize("task", ["field_mapping", "persisted_result"])
@pytest.mark.parametrize("bad_hash", ["proof.pdf", True, "a" * 63, "A" * 64])
def test_attachment_digest_rejects_filename_flag_or_invalid_digest(tmp_path, task, bad_hash):
    manifest, case = attachment_sample(tmp_path, task, bad_hash)
    with pytest.raises(ValueError, match="FILE_HASH_OBSERVED_INVALID"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


@pytest.mark.parametrize("task", ["field_mapping", "persisted_result"])
@pytest.mark.parametrize("fault,code", [
    ("name_as_expected", "FILE_HASH_EXPECTED_INVALID"),
    ("copied_digest", "FILE_HASH_ORIGINAL_REQUIRED"),
    ("file_fragment", "FILE_HASH_ORIGINAL_REQUIRED"),
    ("normalization", "FILE_HASH_COMPARISON_INVALID"),
])
def test_attachment_digest_rejects_unsupported_proof(tmp_path, task, fault, code):
    manifest, case = attachment_sample(tmp_path, task)
    if fault == "name_as_expected":
        manifest["bindings"]["files.original"] = manifest["bindings"]["profile.full_name"]
    elif fault == "copied_digest":
        manifest["bindings"]["files.original"] = case["proof"]["readback"]
    elif fault == "file_fragment":
        manifest["sources"]["original"]["offset"] = 0
    else:
        case["proof"]["mode"] = "whitespace"
    with pytest.raises(ValueError, match=code):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


@pytest.mark.parametrize("observed,status", [("b" * 64, "mismatch"), ("", "missing")])
def test_attachment_failure_remains_a_receipt_not_upload_gold(tmp_path, observed, status):
    manifest, case = attachment_sample(tmp_path, "persisted_result", observed, status)
    assert validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], []) == case
    manifest, case = attachment_sample(tmp_path, "field_mapping", observed)
    with pytest.raises(ValueError, match="MAPPING_READBACK_MISMATCH"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def observed_draft_sample(tmp_path):
    manifest, case = sample(tmp_path)
    raw = {
        "checkpoint": {
            "at": "2026-10-28T00:00:30Z",
            "url": "https://example.test/mypage",
            "snapshot": "작성 중인 지원서\n마지막 저장: 2026.10.28 09:00\n/positions/42/apply",
        },
        "link": "/positions/42/apply",
        "marker": "마지막 저장: 2026.10.28 09:00",
        "url": "https://example.test/positions/42/apply",
    }
    path = tmp_path / "checkpoint.json"
    data = json.dumps(raw, ensure_ascii=False).encode()
    path.write_bytes(data)
    manifest["sources"]["checkpoint"] = {
        "path": str(path),
        "size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }
    proof = case["proof"]
    del proof["save_time"]
    proof["persistence_mode"] = "observed_draft"
    for key, pointer in [
        ("draft_checkpoint", "checkpoint"),
        ("application_link", "link"),
        ("saved_marker", "marker"),
        ("reopened_url", "url"),
    ]:
        proof[key] = {"source": "checkpoint", "pointer": "/" + pointer}
    return manifest, case, raw, path


def test_observed_draft_preserves_readback_without_claiming_save_click(tmp_path):
    manifest, case, _, _ = observed_draft_sample(tmp_path)
    out = tmp_path / "out"
    report = build_dataset(manifest, [case], review(manifest, [case]), {"synthetic": "dev"}, out)
    assert report["accepted"] == 1 and not report["rejected"]
    row = json.loads((out / "dev.jsonl").read_text())
    assert row["persistence_mode"] == "observed_draft"
    assert "마지막 저장" not in json.dumps(row, ensure_ascii=False)


@pytest.mark.parametrize(
    "fault,code",
    [
        ("failed_click_time", "PERSISTENCE_PROOF_MIXED"),
        ("submitted", "PERSISTENCE_PROOF_MIXED"),
        ("unknown_mode", "PERSISTENCE_MODE_INVALID"),
        ("missing_marker", "SAVED_MARKER_NOT_GROUNDED"),
        ("no_draft", "DRAFT_STATE_NOT_GROUNDED"),
        ("missing_link", "DRAFT_LINK_NOT_GROUNDED"),
        ("wrong_application", "DRAFT_APPLICATION_MISMATCH"),
        ("foreign_origin", "DRAFT_APPLICATION_MISMATCH"),
        ("future_checkpoint", "READBACK_ORDER_INVALID"),
        ("wrong_value", "MAPPING_READBACK_MISMATCH"),
    ],
)
def test_observed_draft_rejects_unrelated_or_unsupported_evidence(tmp_path, fault, code):
    manifest, case, raw, path = observed_draft_sample(tmp_path)
    proof = case["proof"]
    if fault == "failed_click_time":
        proof["save_time"] = {"source": "raw", "pointer": "/save"}
    elif fault == "submitted":
        proof["readback_stage"] = "submitted_readonly"
    elif fault == "unknown_mode":
        proof["persistence_mode"] = "auto_save_guessed"
    elif fault == "missing_marker":
        raw["marker"] = "마지막 저장: 없는 시각"
    elif fault == "no_draft":
        raw["checkpoint"]["snapshot"] = raw["checkpoint"]["snapshot"].replace("작성 중인 지원서", "완료된 지원서")
    elif fault == "missing_link":
        raw["link"] = "/positions/43/apply"
    elif fault == "wrong_application":
        raw["url"] = "https://example.test/positions/43/apply"
    elif fault == "foreign_origin":
        raw["checkpoint"]["url"] = "https://other.test/mypage"
    elif fault == "future_checkpoint":
        raw["checkpoint"]["at"] = "2026-10-28T00:02:00Z"
    else:
        proof["readback"]["pointer"] = "/different"
    data = json.dumps(raw, ensure_ascii=False).encode()
    path.write_bytes(data)
    manifest["sources"]["checkpoint"].update(size=len(data), sha256=hashlib.sha256(data).hexdigest())
    with pytest.raises(ValueError, match=code):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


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


def test_rejected_site_is_not_counted_as_verified_group(tmp_path):
    manifest, case = sample(tmp_path)
    invalid = copy.deepcopy(case)
    invalid.update(id="other-site", group_id="unverified-form")
    invalid["proof"]["readback"]["pointer"] = "/different"
    cases = [case, invalid]
    report = build_dataset(manifest, cases, review(manifest, cases), {"synthetic": "train"}, tmp_path / "out")
    assert report["groups"] == 1 and report["attempted_groups"] == 2
    assert report["rejected"] == [{"index": 1, "code": "MAPPING_READBACK_MISMATCH"}]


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


@pytest.mark.parametrize("value", ["2026.09", "2026-09-11", "2026/09/11", "202609"])
def test_month_precision_is_explicit_and_validated(value):
    assert comparable(value, "year_month") == "2026-09"


@pytest.mark.parametrize("value", ["2026.13", "2026-02-30", "2026-9", "2026", "202613", "202600", "20269", "20260911"])
def test_invalid_month_precision_is_not_normalized(value):
    with pytest.raises(ValueError, match="DATE_FORMAT_INVALID"):
        comparable(value, "year_month")


@pytest.mark.parametrize(
    "value,display,error",
    [
        ("한국어 답변", "6/800", None),
        ("한국어 답변", "16/800", "COUNTER_VALUE_MISMATCH"),
        ("한국어 답변", "6/900", "COUNTER_SAMPLE_INVALID"),
        ("abc def", "7/800", "COUNTER_UNIT_AMBIGUOUS"),
    ],
)
def test_counter_needs_actual_non_ascii_readback(tmp_path, value, display, error):
    raw = json.dumps({"value": value, "display": display}, ensure_ascii=False).encode()
    path = tmp_path / "counter.json"
    path.write_bytes(raw)
    store = EvidenceStore({"counter": {"path": str(path), "sha256": hashlib.sha256(raw).hexdigest(), "size": len(raw)}})
    proof = {
        "counter_samples": {
            "q1": {
                "value": {"source": "counter", "pointer": "/value"},
                "display": {"source": "counter", "pointer": "/display"},
            }
        }
    }
    question = {"id": "q1", "max_length": 800, "length_unit": "character"}
    if error:
        with pytest.raises(ValueError, match=error):
            verify_question_limit(question, "0/800", proof, store)
    else:
        verify_question_limit(question, "0/800", proof, store)
    with pytest.raises(ValueError, match="COUNTER_SAMPLE_REQUIRED"):
        verify_question_limit(question, "0/800", {}, store)


def test_none_observed_requires_entire_reviewed_observation(tmp_path):
    manifest, case = sample(tmp_path)
    case.update(task="questions", category="essay")
    case["proof"]["observation"]["pointer"] = "/wrong_screen"
    # 합성 원문을 직접 검수했다는 가정. 의미 정답은 호출자가 검수하며 코드는 범위 축소를 막는다.
    source = EvidenceStore(manifest["sources"]).read(case["proof"]["observation"])
    case["input"] = {"text": source, "condition": "합성 양식의 현재 보이는 화면"}
    case["target"] = {"status": "none_observed", "questions": []}
    with pytest.raises(ValueError, match="NEGATIVE_REVIEW_REQUIRED"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    case["proof"]["visible_form_reviewed"] = True
    validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    case["input"]["text"] = source[:-1]
    with pytest.raises(ValueError, match="NEGATIVE_OBSERVATION_INCOMPLETE"):
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


@pytest.mark.parametrize("kind,decision", [("radio", "select"), ("number", "fill")])
def test_custom_form_fields_keep_their_action_type(tmp_path, kind, decision):
    manifest, case = sample(tmp_path)
    case["input"]["field"]["kind"] = kind
    case["target"]["decision"] = decision
    validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])


def test_range_label_does_not_confuse_minimum_with_maximum():
    verify_question_limit(
        {"id": "q1", "max_length": 1000, "length_unit": "character"}, "[300자 이상 1000자 이내]", {}, EvidenceStore({})
    )
    with pytest.raises(ValueError, match="LIMIT_NOT_GROUNDED"):
        verify_question_limit(
            {"id": "q1", "max_length": 300, "length_unit": "character"},
            "[300자 이상 1000자 이내]",
            {},
            EvidenceStore({}),
        )


@pytest.mark.parametrize(
    "evidence,maximum,valid", [("1 ~ 500 자", 500, True), ("1 ~ 500 자", 1, False), ("500 ~ 1 자", 1, False)]
)
def test_explicit_range_uses_upper_bound(evidence, maximum, valid):
    q = {"id": "q1", "max_length": maximum, "length_unit": "character"}
    if valid:
        verify_question_limit(q, evidence, {}, EvidenceStore({}))
    else:
        with pytest.raises(ValueError, match="LIMIT_NOT_GROUNDED"):
            verify_question_limit(q, evidence, {}, EvidenceStore({}))


@pytest.mark.parametrize(
    "marker,count,accepted",
    [
        ("공백포함", True, True),
        ("공백 제외", False, True),
        ("공백포함", False, False),
        ("최대", True, False),
        ("공백포함 또는 공백제외", True, False),
    ],
)
def test_space_count_requires_unambiguous_source_marker(tmp_path, marker, count, accepted):
    manifest, case = sample(tmp_path)
    path = tmp_path / "private.json"
    raw = json.loads(path.read_text())
    raw["screen"] = f"지원 동기 ({marker}, 최대 100자)"
    data = json.dumps(raw, ensure_ascii=False).encode()
    path.write_bytes(data)
    manifest["sources"]["raw"].update(size=len(data), sha256=hashlib.sha256(data).hexdigest())
    evidence = {"source": "raw", "pointer": "/screen"}
    case.update(task="questions", category="essay")
    case["input"] = {"text": raw["screen"], "condition": "합성 양식"}
    case["target"] = {
        "status": "observed",
        "questions": [
            {
                "id": "q1",
                "text": "지원 동기",
                "max_length": 100,
                "length_unit": "character",
                "required": None,
                "count_spaces": count,
                "condition": "합성 양식",
            }
        ],
    }
    case["proof"].update(observation=evidence, limits={"q1": evidence}, spaces={"q1": evidence})
    if accepted:
        validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
    else:
        with pytest.raises(ValueError, match="SPACE_COUNT_NOT_GROUNDED"):
            validate_case(case, EvidenceStore(manifest["sources"]), manifest["bindings"], [])
