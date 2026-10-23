import copy
import json
import socket
import subprocess
import sys

import pytest

from app.ai.form_preflight import assess_form
from tests.ai.form_fixtures import NOW, binding, case, field, seal


def run(data, ctx, now=NOW):
    return assess_form(data, ctx, now=now)


def test_confirmed_questions_are_not_generation_or_submission_authorization():
    data, ctx = case()
    data["draft_bindings"] = [binding(data)]
    before = copy.deepcopy((data, ctx))
    result = run(data, ctx)
    assert result["status"] == "ready" and result["form_ready_for_drafting"]
    assert result["eligible_question_refs"] == ["essay-1"]
    assert result["draft_checks"][0]["status"] == "current_form_binding"
    assert result["draft_checks"][0]["answer_validated"] is False
    assert not any(result[k] for k in ["generation_authorized", "submission_allowed", "training_allowed"])
    assert (data, ctx) == before
    assert "지원 동기" not in json.dumps(result, ensure_ascii=False)


@pytest.mark.parametrize(
    "key,value,code",
    [
        ("principal_id", "other-user", "APPLICATION_ACCESS_DENIED"),
        ("application_ref", "other-application", "APPLICATION_ACCESS_DENIED"),
        ("position_ref", "other-position", "APPLICATION_TARGET_CHANGED"),
        ("branch_ref", "experienced", "APPLICATION_TARGET_CHANGED"),
    ],
)
def test_application_guard_precedes_private_snapshot_processing(key, value, code):
    data, ctx = case()
    ctx[key] = value
    data["snapshot"] = {"secret": "malformed-private-data"}
    result = run(data, ctx)
    assert result["issues"] == [code] and result["fields"] == []
    assert "malformed-private-data" not in json.dumps(result)


@pytest.mark.parametrize(
    "key,value,status,code",
    [
        ("owner_id", "other-user", "forbidden", "FORM_ACCESS_DENIED"),
        ("position_ref", "other-position", "needs_form", "FORM_TARGET_CHANGED"),
        ("branch_ref", "other-branch", "needs_form", "FORM_TARGET_CHANGED"),
        ("scope", "posting", "needs_form", "POSTING_IS_NOT_FORM"),
    ],
)
def test_other_owner_target_and_posting_scope_never_release_questions(key, value, status, code):
    data, ctx = case()
    data["snapshot"][key] = value
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == status and result["issues"] == [code]
    assert result["eligible_question_refs"] == result["fields"] == []


def test_missing_and_unknown_current_form_need_observation():
    data, ctx = case()
    ctx.update(current_form_revision=None, current_form_sha256=None)
    assert run(data, ctx)["issues"] == ["CURRENT_FORM_UNCONFIRMED"]
    data["snapshot"] = None
    assert run(data, ctx)["issues"] == ["FORM_NOT_OBSERVED"]


@pytest.mark.parametrize("key,value", [("current_form_revision", "v2"), ("current_form_sha256", "f" * 64)])
def test_changed_current_snapshot_is_rejected_before_field_output(key, value):
    data, ctx = case()
    ctx[key] = value
    result = run(data, ctx)
    assert result["status"] == "stale_form" and result["fields"] == []


@pytest.mark.parametrize(
    "access,status", [("requires_auth", "needs_auth"), ("blocked", "needs_form"), ("unreadable", "needs_form")]
)
def test_access_failures_are_not_no_questions(access, status):
    data, ctx = case()
    data["snapshot"].update(access=access, completeness="partial", unread_reasons=[access])
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == status and not result["form_ready_for_drafting"]
    assert result["eligible_question_refs"] == []


@pytest.mark.parametrize(
    "change,code",
    [
        ("snapshot", "FORM_HASH_MISMATCH"),
        ("document", "DOCUMENT_HASH_MISMATCH"),
        ("span", "EVIDENCE_SPAN_MISMATCH"),
        ("future", "OBSERVATION_IN_FUTURE"),
    ],
)
def test_tampered_hash_unicode_span_and_future_observation_fail(change, code):
    data, ctx = case()
    snap = data["snapshot"]
    if change == "snapshot":
        snap["fields"][0]["label"] = "변조"
    elif change == "document":
        snap["documents"][0]["text"] += "변조"
    elif change == "span":
        # 앞 이모지를 UTF-16 두 칸으로 계산한 인덱스는 Python code point와 다르다.
        snap["evidence"][0]["start"] += 1
        snap["evidence"][0]["end"] += 1
    else:
        snap["observed_at"] = "2026-10-23T06:01:00+00:00"
    if change != "snapshot":
        seal(data, ctx)
    result = run(data, ctx)
    assert result["issues"] == [code] and result["fields"] == []


@pytest.mark.parametrize(
    "key", ["observation_accepted", "coverage_verified", "verified_evidence_refs", "verified_field_refs"]
)
def test_unreviewed_observation_or_model_claims_cannot_make_full_readiness(key):
    data, ctx = case()
    ctx[key] = [] if key.endswith("refs") else False
    result = run(data, ctx)
    assert not result["form_ready_for_drafting"]
    assert result["status"] not in {"ready", "no_questions"}


def test_partial_form_keeps_confirmed_question_refs_without_full_completion():
    data, ctx = case()
    data["snapshot"].update(completeness="partial", unread_reasons=["next-page-unread"])
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == "partial" and result["eligible_question_refs"] == ["essay-1"]
    assert not result["form_ready_for_drafting"]


def test_empty_requires_complete_reviewed_form_not_posting_or_partial():
    data, ctx = case()
    data["snapshot"]["fields"] = []
    ctx["verified_field_refs"] = []
    seal(data, ctx)
    assert run(data, ctx)["status"] == "no_questions"
    ctx["coverage_verified"] = False
    assert run(data, ctx)["status"] == "needs_form"
    ctx["coverage_verified"] = True
    data["snapshot"]["scope"] = "posting"
    seal(data, ctx)
    assert run(data, ctx)["status"] == "needs_form"


@pytest.mark.parametrize("state", ["not_stated", "unknown", "conflicting"])
def test_missing_required_is_not_optional(state):
    data, ctx = case()
    data["snapshot"]["fields"][0]["required"].update(state=state, value=None, evidence_refs=[])
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == "needs_confirmation" and result["eligible_question_refs"] == []


@pytest.mark.parametrize(
    "key,value,code",
    [
        ("unit", None, "COUNTING_RULE_UNCONFIRMED"),
        ("count_spaces", None, "COUNTING_RULE_UNCONFIRMED"),
        ("counting_rule", None, "COUNTING_RULE_UNCONFIRMED"),
        ("max_length", None, "MAX_LENGTH_UNCONFIRMED"),
        ("max_length", 0, "ZERO_LENGTH_LIMIT"),
    ],
)
def test_unknown_length_rules_and_zero_are_not_unlimited(key, value, code):
    data, ctx = case()
    data["snapshot"]["fields"][0]["length"][key] = value
    seal(data, ctx)
    result = run(data, ctx)
    assert code in result["fields"][0]["issues"] and result["eligible_question_refs"] == []


def test_bytes_require_encoding_and_explicit_unlimited_is_distinct():
    data, ctx = case()
    rule = data["snapshot"]["fields"][0]["length"]
    rule.update(unit="bytes", counting_rule="UTF-8 encoded bytes")
    seal(data, ctx)
    assert "ENCODING_UNCONFIRMED" in run(data, ctx)["fields"][0]["issues"]
    rule["encoding"] = "utf-8"
    seal(data, ctx)
    assert run(data, ctx)["status"] == "ready"
    rule.update(
        state="unlimited",
        min_length=None,
        max_length=None,
        unit=None,
        count_spaces=None,
        encoding=None,
        counting_rule=None,
    )
    seal(data, ctx)
    assert run(data, ctx)["status"] == "ready"
    rule.update(state="not_stated", evidence_refs=[])
    seal(data, ctx)
    assert run(data, ctx)["status"] == "needs_confirmation"


def test_explicit_non_applicable_question_does_not_require_drafting():
    data, ctx = case()
    data["snapshot"]["fields"][0]["applies"]["value"] = False
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == "no_questions" and result["fields"][0]["status"] == "not_applicable"


def test_attachments_and_consent_are_preserved_without_input_authorization():
    data, ctx = case()
    data["snapshot"]["fields"].extend([field("file-1", "attachment"), field("consent-1", "consent")])
    ctx["verified_field_refs"].extend(["file-1", "consent-1"])
    seal(data, ctx)
    result = run(data, ctx)
    assert result["eligible_question_refs"] == ["essay-1"]
    assert "USER_ACTION_REQUIRED" in result["fields"][2]["issues"]
    assert result["submission_allowed"] is False
    data["snapshot"]["fields"][1]["attachment"]["max_bytes"] = None
    seal(data, ctx)
    assert "ATTACHMENT_CONSTRAINTS_UNCONFIRMED" in run(data, ctx)["fields"][1]["issues"]


def test_old_drafts_remain_reconfirmation_even_when_field_ref_and_order_match():
    data, ctx = case()
    old = binding(data)
    data["snapshot"]["form_revision"] = "form-v2"
    data["snapshot"]["fields"][0]["length"]["max_length"] = 300
    seal(data, ctx)
    data["draft_bindings"] = [old, binding(data, "current-draft"), binding(data, "missing-field", "essay-removed")]
    result = run(data, ctx)
    assert [d["status"] for d in result["draft_checks"]] == [
        "needs_reconfirmation",
        "current_form_binding",
        "needs_reconfirmation",
    ]
    assert not any(d["answer_validated"] for d in result["draft_checks"])


def test_request_errors_are_redacted_and_do_not_call_network(monkeypatch):
    def deny(*args, **kwargs):
        raise AssertionError("네트워크 금지")

    monkeypatch.setattr(socket.socket, "connect", deny)
    data, ctx = case()
    assert run(data, ctx)["status"] == "ready"
    data["snapshot"]["fields"][0]["answer"] = "private-secret"
    result = run(data, ctx)
    assert result["issues"] == ["INVALID_REQUEST"] and "private-secret" not in json.dumps(result)
    assert run(None, ctx)["status"] == "failed"
    data, ctx = case()
    assert run(data, ctx, now=NOW.replace(tzinfo=None))["status"] == "failed"


def test_import_does_not_load_gpu_libraries():
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys; import app.ai.form_preflight; assert not {'torch','vllm','transformers'} & set(sys.modules)",
        ],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )
    assert result.returncode == 0, result.stderr


def test_unclassified_field_cannot_prove_no_essay_questions():
    data, ctx = case()
    data["snapshot"]["fields"] = [field("unclassified", "other")]
    ctx["verified_field_refs"] = ["unclassified"]
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == "needs_confirmation"
    assert "FIELD_KIND_UNCONFIRMED" in result["fields"][0]["issues"]


def test_zero_attachment_limit_does_not_mean_unlimited():
    data, ctx = case()
    data["snapshot"]["fields"] = [field("file-1", "attachment")]
    data["snapshot"]["fields"][0]["attachment"]["max_bytes"] = 0
    ctx["verified_field_refs"] = ["file-1"]
    seal(data, ctx)
    result = run(data, ctx)
    assert result["status"] == "needs_confirmation"
    assert "ZERO_ATTACHMENT_LIMIT" in result["fields"][0]["issues"]


@pytest.mark.parametrize("key", ["verified_field_refs", "verified_evidence_refs"])
def test_review_references_from_other_version_are_rejected(key):
    data, ctx = case()
    ctx[key].append("another-version-ref")
    assert run(data, ctx)["issues"] == ["REVIEW_EVIDENCE_MISMATCH"]


def test_public_form_is_usable_only_with_matching_authenticated_application():
    data, ctx = case()
    data["snapshot"].update(visibility="public", owner_id=None)
    seal(data, ctx)
    assert run(data, ctx)["status"] == "ready"
    ctx["application_ref"] = "another-application"
    assert run(data, ctx)["status"] == "forbidden"


def test_input_size_limit_and_cycles_fail_without_raw_response():
    data, ctx = case()
    data["snapshot"]["documents"][0]["text"] = "x" * 2_000_001
    assert run(data, ctx)["issues"] == ["INVALID_REQUEST"]
    data["cycle"] = data
    assert run(data, ctx)["issues"] == ["INVALID_REQUEST"]


@pytest.mark.parametrize("text", ["", " \n\t"])
def test_blank_document_cannot_prove_no_questions(text):
    from app.ai.intake_contract import text_sha256

    data, ctx = case()
    data["snapshot"].update(
        fields=[], evidence=[], documents=[{"document_id": "empty", "text": text, "sha256": text_sha256(text)}]
    )
    ctx.update(verified_field_refs=[], verified_evidence_refs=[])
    seal(data, ctx)
    result = run(data, ctx)
    assert result["issues"] == ["INVALID_REQUEST"] and not result["form_ready_for_drafting"]
