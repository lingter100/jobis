"""합성 자료의 CPU 계약 회귀. 실제 생산자 통합·모델 정확도 시험이 아니다."""

import copy
import json
import socket
import subprocess
import sys
from pathlib import Path

import pytest
from conftest import NOW, refresh

from app.ai.posting_intake import adapt_v3


def run(case):
    return adapt_v3(*case, now=NOW)


def codes(result):
    return {issue["code"] for issue in result["issues"]}


def blocked(result, code, outcome=None):
    assert code in codes(result), result["issues"]
    assert result["payload"] is None
    assert not result["candidate_valid"]
    assert not result["publication_allowed"] and not result["draft_ready"]
    if outcome:
        assert result["outcome"] == outcome


def both(case, edit):
    raw = json.loads(case[0]["raw"])
    edit(raw)
    edit(case[0]["label"])
    case[0]["raw"] = json.dumps(raw, ensure_ascii=False)
    refresh(case)


def test_valid_mapping_preserves_source_and_does_not_publish(case):
    before = copy.deepcopy(case)
    result = run(case)
    assert result["outcome"] == "ok" and result["candidate_valid"]
    assert not result["publication_allowed"] and not result["draft_ready"]
    payload = result["payload"]
    assert payload["apply_link"]["value"] == "apply-1"
    assert payload["positions"][0]["headcount"]["value"] == 0
    assert payload["positions"][0]["position_ref"] == "snapshot-1:job:0"
    assert payload["schedule"]["application_close"] == dict(
        case[0]["label"]["end"],
        timezone={
            "state": "unknown",
            "value": None,
            "evidence_ids": [],
        },
    )
    assert "questions" not in payload
    assert result["audit"]["record"] == case[0] and case == before
    result["audit"]["record"]["label"]["title"]["value"] = "변경"
    assert case == before
    assert all(e["grounding"] == "exact_unique" for e in result["evidence"])
    assert result["audit"]["producer_metrics"]["sec_per_item"] == 1.25


@pytest.mark.parametrize(
    "scope,code", [("posting", "FORM_SCOPE_UNCONFIRMED"), ("public_application_form", "FORM_CONSTRAINTS_UNCONFIRMED")]
)
@pytest.mark.parametrize("empty", [False, True])
def test_questions_never_claim_form_complete(case, scope, code, empty):
    case[1]["snapshot"]["scope"] = scope
    case[1]["requested_fields"] = ["questions"]
    if empty:
        both(case, lambda label: label["questions"].update(items=[]))
    refresh(case)
    result = run(case)
    blocked(result, code, "needs_review")
    q = result["audit"]["normalized_candidate"]["questions"]
    assert q["status"] == "partial" and q["form_revision"] is None
    if not empty:
        item = q["items"][0]
        assert item["length_unit"]["value"] == "bytes" and item["count_spaces"]["value"] is False
        for key in ("required", "min_length", "applies_to"):
            assert item[key] == {"value": None, "state": "unknown", "evidence_ids": []}


@pytest.mark.parametrize("unit,expected", [("character", "characters"), ("byte", "bytes"), ("word", "words")])
def test_explicit_unit_conversion(case, unit, expected):
    both(case, lambda label: label["questions"]["items"][0]["length_unit"].update(value=unit))
    case[1]["requested_fields"] = ["questions"]
    assert run(case)["audit"]["normalized_candidate"]["questions"]["items"][0]["length_unit"]["value"] == expected


@pytest.mark.parametrize("mode", ["same", "whitespace", "other_document"])
def test_repeated_quote_is_ambiguous_even_if_first_exact(case, mode):
    quote = case[0]["label"]["evidence"][0]["quote"]
    if mode == "whitespace":
        quote = quote.replace(" ", "\n\t")
    if mode == "other_document":
        case[1]["snapshot"]["documents"].append({"document_id": "other", "text": quote, "sha256": "0" * 64})
    else:
        case[1]["snapshot"]["documents"][0]["text"] += quote
    refresh(case)
    blocked(run(case), "AMBIGUOUS_EVIDENCE", "needs_review")


def test_normalized_unique_preserves_raw_and_ignores_producer_verified_flag(case):
    original = json.loads(case[0]["raw"])
    original["evidence"][0]["quote"] = original["evidence"][0]["quote"].replace(" ", "\n  ")
    case[0]["raw"] = json.dumps(original, ensure_ascii=False)
    case[0]["label"]["evidence"][0]["verified"] = False
    refresh(case)
    result = run(case)
    assert result["outcome"] == "ok"
    assert result["evidence"][0]["grounding"] == "normalized_unique"
    assert result["audit"]["record"]["raw"] == case[0]["raw"]


@pytest.mark.parametrize("offset", [-1, 1, 10000])
def test_forged_or_utf16_offset_rejected(case, offset):
    # 앞의 emoji는 UTF-16에서 2칸이다. JS 문자열 인덱스를 그대로 쓰면 +1이 되어 실패해야 한다.
    for key in ("start", "end"):
        case[0]["label"]["evidence"][0][key] += offset
    refresh(case)
    blocked(run(case), "INVALID_EVIDENCE_SPAN", "failed")


def test_unsupported_quote_is_not_verified_by_flag(case):
    raw = json.loads(case[0]["raw"])
    raw["evidence"][0]["quote"] = "원문에 없는 회사"
    case[0]["raw"] = json.dumps(raw, ensure_ascii=False)
    case[0]["label"]["evidence"][0]["quote"] = "원문에 없는 회사"
    refresh(case)
    blocked(run(case), "UNSUPPORTED_EVIDENCE", "failed")


@pytest.mark.parametrize("has_image", [False, True])
def test_text_downgraded_to_image_remains_unverified(case, has_image):
    case[0]["label"]["evidence"][0].update(kind="image", document_id=None, start=None, end=None, verified=False)
    if has_image:
        case[1]["snapshot"]["images"] = [{"image_id": "capture", "sha256": "e" * 64}]
    refresh(case)
    result = run(case)
    blocked(result, "IMAGE_EVIDENCE_UNVERIFIED", "needs_review" if has_image else "failed")
    assert result["audit"]["record"]["label"]["company_name"]["state"] == "known"


@pytest.mark.parametrize(
    "edit",
    [
        lambda x: x["title"].update(value=""),
        lambda x: x["title"].update(evidence_ids=[]),
        lambda x: x["title"].update(evidence_ids=["missing"]),
        lambda x: x["title"].update(evidence_ids=["title", "title"]),
        lambda x: x["company_type"].update(value="unknown"),
        lambda x: x["company_type"].update(state="conflicting", evidence_ids=["company"]),
        lambda x: x["company_type"].update(state="not_applicable"),
        lambda x: x["jobs"][0]["headcount"].update(value=True),
        lambda x: x["jobs"][0]["career_level"].update(value="인턴"),
        lambda x: x["questions"]["items"][0]["length_unit"].update(value="bytes"),
        lambda x: x["questions"]["items"][0]["count_spaces"].update(value=0),
        lambda x: x["evidence"].append(copy.deepcopy(x["evidence"][0])),
        lambda x: x.update(schema_version="posting-extract.v4"),
        lambda x: x.update(unexpected="ignore validation"),
    ],
)
def test_invalid_producer_contract_fails_closed(case, edit):
    both(case, edit)
    blocked(run(case), "INVALID_OUTPUT", "failed")


@pytest.mark.parametrize("raw", ['{"schema_version":1,"schema_version":2}', '{"x":NaN}', "{", "[]"])
def test_malformed_json_is_preserved_and_rejected(case, raw):
    case[0]["raw"] = raw
    refresh(case)
    result = run(case)
    assert result["outcome"] == "failed" and result["payload"] is None
    assert result["audit"]["record"]["raw"] == raw


@pytest.mark.parametrize(
    "field", ["code_revision", "model_revision", "prompt_sha256", "schema_sha256", "config_sha256"]
)
def test_incomplete_artifact_is_review_not_success(case, field):
    case[1]["expected_artifact"][field] = None
    blocked(run(case), "PROVENANCE_INCOMPLETE", "needs_review")


def test_legacy_record_without_receipt_is_quarantined(case):
    blocked(adapt_v3(case[0], case[1], now=NOW), "PROVENANCE_INCOMPLETE", "needs_review")


@pytest.mark.parametrize("part", ["request", "input", "raw", "label", "artifact", "sampling"])
def test_receipt_replay_or_tampering_rejected(case, part):
    record, _request, receipt = case
    if part == "request":
        receipt["request_id"] = "other-request"
    elif part in ("input", "raw", "label"):
        receipt[part + "_sha256"] = "0" * 64
    elif part == "artifact":
        receipt["artifact"]["model_revision"] = "f" * 40
    else:
        record["sampling"]["max_tokens"] = 4096
    blocked(run(case), "PROVENANCE_MISMATCH", "failed")


@pytest.mark.parametrize("field", ["normalizer_version", "observed_at", "images"])
def test_receipt_binds_nontext_input_identity(case, field):
    case[1]["snapshot"][field] = {
        "normalizer_version": "different",
        "observed_at": "2026-10-24T00:00:00Z",
        "images": [{"image_id": "other", "sha256": "f" * 64}],
    }[field]
    blocked(run(case), "PROVENANCE_MISMATCH", "failed")


@pytest.mark.parametrize("field", ["model", "prompt_version"])
def test_wrong_model_or_prompt_rejected(case, field):
    case[0][field] = "other"
    blocked(run(case), "ARTIFACT_MISMATCH", "failed")


@pytest.mark.parametrize("field", ["current_snapshot_id", "current_content_sha256"])
def test_stale_result_is_not_used(case, field):
    case[1][field] = "other" if field.endswith("id") else "f" * 64
    blocked(run(case), "STALE_SNAPSHOT", "failed")


@pytest.mark.parametrize("field", ["text", "sha256"])
def test_source_hash_is_recomputed(case, field):
    case[1]["snapshot"]["documents"][0][field] = "바뀐 원문" if field == "text" else "0" * 64
    blocked(run(case), "INPUT_HASH_MISMATCH", "failed")


@pytest.mark.parametrize("mode", ["cancelled", "expired", "deadline"])
def test_cancelled_late_response_never_processed(case, mode):
    request = case[1]
    if mode == "deadline":
        request["deadline_at"] = NOW.isoformat()
    else:
        request["state"] = mode
    result = adapt_v3(object(), request, now=NOW)
    blocked(result, "CANCELLED" if mode == "cancelled" else "REQUEST_EXPIRED", "cancelled")
    assert result["audit"] == {}


@pytest.mark.parametrize(
    "field,value,code",
    [
        ("status", "failed", "PRODUCER_FAILED"),
        ("error", "실행 오류", "PRODUCER_FAILED"),
        ("finish_reason", "length", "OUTPUT_TRUNCATED"),
    ],
)
def test_failed_and_truncated_records(case, field, value, code):
    case[0][field] = value
    blocked(run(case), code, "failed")


@pytest.mark.parametrize(
    "edit,code",
    [
        (lambda x: x.update(jobs=[]), "EMPTY_JOBS"),
        (lambda x: x["jobs"][0]["name"].update(state="unknown", value=None), "JOB_IDENTITY_UNKNOWN"),
        (lambda x: x["title"].update(state="unknown", value=None), "POSTING_IDENTITY_UNKNOWN"),
        (
            lambda x: x["company_type"].update(state="conflicting", evidence_ids=["company", "title"]),
            "SEMANTIC_CONFLICT",
        ),
        (lambda x: x.update(issues=["확인 필요"]), "PRODUCER_REVIEW_REQUIRED"),
        (lambda x: x["questions"]["items"][0]["max_length"].update(value=0), "QUESTION_LIMIT_UNCONFIRMED"),
    ],
)
def test_semantically_incomplete_records_require_review(case, edit, code):
    both(case, edit)
    blocked(run(case), code, "needs_review")


def test_postprocess_change_cannot_silently_replace_model_claim(case):
    case[0]["label"]["title"]["value"] = "다른 제목"
    refresh(case)
    blocked(run(case), "INVALID_OUTPUT", "failed")


def test_postprocess_downgrade_and_evidence_removal_are_preserved(case):
    case[0]["label"]["company_name"].update(state="unknown", value=None, evidence_ids=[])
    case[0]["label"]["evidence"] = [e for e in case[0]["label"]["evidence"] if e["id"] != "company"]
    refresh(case)
    result = run(case)
    blocked(result, "POSTPROCESS_DOWNGRADED", "needs_review")
    assert "POSTPROCESS_EVIDENCE_REMOVED" in codes(result)
    assert json.loads(result["audit"]["record"]["raw"])["company_name"]["state"] == "known"


@pytest.mark.parametrize("mode", ["missing", "disallowed", "ambiguous"])
def test_application_url_must_be_unique_observed_allowed_link(case, mode):
    links = case[1]["snapshot"]["links"]
    if mode == "missing":
        links.clear()
    elif mode == "disallowed":
        links[0]["allowed"] = False
    else:
        links.append(dict(links[0], link_id="apply-2"))
    refresh(case)
    result = run(case)
    blocked(result, "UNOBSERVED_APPLICATION_LINK", "needs_review")
    assert result["audit"]["normalized_candidate"]["apply_link"]["state"] == "unknown"


def test_partial_source_cannot_confirm_not_stated(case):
    case[1]["snapshot"].update(completeness="partial", unread_reasons=["페이지 누락"])
    refresh(case)
    blocked(run(case), "INPUT_INCOMPLETE", "needs_review")


@pytest.mark.parametrize(
    "edit",
    [
        lambda r: r.update(visibility="private"),
        lambda r: r.update(deadline_at="2026-10-23T12:00:00"),
        lambda r: r["snapshot"].update(observed_at="2026-10-23"),
        lambda r: r["snapshot"]["links"][0].update(href="javascript:alert(1)"),
        lambda r: r["snapshot"]["links"][0].update(href="https://user:secret@example.com/"),
        lambda r: r["snapshot"]["links"][0].update(document_id="missing"),
        lambda r: r["snapshot"]["documents"].append(copy.deepcopy(r["snapshot"]["documents"][0])),
        lambda r: r.update(requested_fields=["title", "title"]),
        lambda r: r.update(cookie="not permitted"),
    ],
)
def test_request_boundary_rejects_invalid_observations(case, edit):
    edit(case[1])
    result = run(case)
    blocked(result, "INVALID_INPUT", "failed")
    assert "secret" not in json.dumps(result["issues"]) and "cookie" not in result["audit"]


@pytest.mark.parametrize(
    "sampling", [None, {}, {"temperature": False, "max_tokens": 1}, {"temperature": 0, "max_tokens": "1"}]
)
def test_invalid_sampling_config_rejected(case, sampling):
    case[0]["sampling"] = sampling
    blocked(run(case), "INVALID_OUTPUT", "failed")


def test_size_limits_reject_without_copying_payload(case):
    case[0]["raw"] = "x" * 2_000_001
    result = run(case)
    blocked(result, "INVALID_OUTPUT", "failed")
    assert result["audit"] == {}
    case[1]["snapshot"]["observed_attributes"] = [{"value": "x" * 2_000_001}]
    blocked(run(case), "INVALID_INPUT", "failed")


def test_idempotency_separates_request_from_snapshot_and_artifact(case):
    initial = run(case)["idempotency_key"]
    case[1]["request_id"] = "retry-request"
    refresh(case)
    assert run(case)["idempotency_key"] == initial
    case[1]["requested_fields"].reverse()
    assert run(case)["idempotency_key"] == initial
    case[1]["expected_artifact"]["model_revision"] = "e" * 40
    refresh(case)
    assert run(case)["idempotency_key"] != initial
    initial = run(case)["idempotency_key"]
    case[1]["snapshot"]["snapshot_id"] = "snapshot-2"
    refresh(case)
    assert run(case)["idempotency_key"] != initial


def test_cpu_module_has_no_network_or_gpu_imports(case, monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("네트워크 호출 금지")

    monkeypatch.setattr(socket.socket, "connect", forbidden)
    assert run(case)["outcome"] == "ok"
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "import sys; import app.ai.posting_intake; "
                "assert not {'torch','vllm','transformers','modeling.posting_extract'} & set(sys.modules)"
            ),
        ],
        cwd=Path(__file__).parents[2],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    assert result.returncode == 0, result.stderr
