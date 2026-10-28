from datetime import timedelta

import pytest

from app.ai.session_form import bind_session_form, field_ref
from app.ai.session_form_contract import seal_capture
from tests.ai.session_form_fixtures import NOW, case


def run(capture, binding, **kwargs):
    return bind_session_form(capture, binding, principal_id=kwargs.pop("principal_id", "user-a"),
                             runner_job_ref="synthetic-run", now=kwargs.pop("now", NOW), **kwargs)


def reseal(capture):
    return seal_capture(capture).model_dump()


def test_private_projection_requires_central_current_form_and_review():
    c, b = case()
    result = run(c, b)
    assert result["status"] == "prepared"
    assert result["preflight"]["status"] == "needs_form"
    assert result["preflight"]["issues"] == ["CURRENT_FORM_UNCONFIRMED"]
    assert result["stored"] is result["generation_authorized"] is result["submission_allowed"] is False
    s = result["request"]["snapshot"]
    assert s["visibility"] == "private" and s["owner_id"] == "user-a"
    assert s["position_ref"] == "central-position" != c["source_position_key"]
    assert s["fields"][0]["kind"] == "essay"
    assert s["fields"][1]["kind"] == "other"  # textarea만으로 의미 확정하지 않음
    for e in s["evidence"]:
        assert s["documents"][0]["text"][e["start"]:e["end"]] == e["quote"]
    assert s["evidence"][0]["start"] != s["evidence"][1]["start"]  # 반복 문항의 첫 위치 오인 방지
    assert s["fields"][0]["length"]["state"] == "unknown"
    assert s["fields"][0]["required"]["state"] == "unknown"


@pytest.mark.parametrize("key,value,code", [
    ("owner_id", "user-b", "FORM_OWNER_MISMATCH"),
    ("session_ref", "other-session", "SITE_SESSION_MISMATCH"),
    ("runner_job_ref", "other-run", "RUNNER_JOB_MISMATCH"),
    ("source_key", "another-posting", "SOURCE_POSITION_MISMATCH"),
    ("source_position_key", "another-position", "SOURCE_POSITION_MISMATCH"),
    ("application_url", "https://careers.example.test/apply/43", "SOURCE_POSITION_MISMATCH"),
])
def test_wrong_owner_session_source_job_is_not_exposed(key, value, code):
    c, b = case(); c[key] = value
    result = run(reseal(c), b)
    assert result["issues"] == [code]
    assert result["request"] is None and result["preflight"] is None


def test_caller_identity_is_separate_from_untrusted_capture():
    c, b = case()
    assert run(c, b, principal_id="user-b")["status"] == "forbidden"


@pytest.mark.parametrize("offset", [-61, 240, 3600])
def test_expired_or_future_binding(offset):
    c, b = case()
    assert run(c, b, now=NOW + timedelta(seconds=offset))["issues"] == ["CENTRAL_BINDING_EXPIRED"]


@pytest.mark.parametrize("stamp", ["2026-10-26T04:58:59+00:00", "2026-10-26T05:00:01+00:00"])
def test_capture_outside_authorized_window(stamp):
    c, b = case(); c["observed_at"] = stamp
    assert run(reseal(c), b)["issues"] == ["OBSERVATION_OUTSIDE_BINDING"]


def test_branch_change_does_not_mix_questions():
    c, b = case(); c["selections"] = [{"key": "job", "value": "design"}]
    assert run(reseal(c), b)["issues"] == ["SELECTED_BRANCH_CHANGED"]


def test_missing_stage_hidden_fields_and_empty_form_never_confirm_no_questions():
    c, b = case(); b["expected_stage_refs"].append("attachments")
    c["stages"][0]["fields"] = []
    c["stages"][0]["unread_reasons"] = ["HIDDEN_OR_DISABLED_CONTROL"]
    result = run(reseal(c), b)
    assert result["status"] == "prepared"
    assert "STAGES_NOT_OBSERVED" in result["issues"]
    assert "HIDDEN_OR_DISABLED_CONTROL" in result["issues"]
    assert result["preflight"]["status"] != "no_questions"


def test_unexpected_stage_rejected():
    c, b = case(); c["stages"][0]["stage_ref"] = "other"
    assert run(reseal(c), b)["issues"] == ["UNEXPECTED_FORM_STAGE"]


@pytest.mark.parametrize("access", ["needs_auth", "blocked", "unreadable"])
def test_access_failure_does_not_look_like_empty_form(access):
    c, b = case(); c.update(access=access, stages=[])
    result = run(reseal(c), b)
    assert result["status"] == ("needs_auth" if access == "needs_auth" else "needs_form")
    assert result["request"] is None


def test_tampered_hash_duplicate_fields_extra_answers_and_cookie_fields_rejected():
    for mutate in [lambda c: c.update(capture_sha256="0" * 64),
                   lambda c: c.update(cookies=["secret"]),
                   lambda c: c["stages"][0]["fields"][0].update(value="private-answer"),
                   lambda c: c["stages"][0]["fields"].append(c["stages"][0]["fields"][0])]:
        c, b = case(); mutate(c)
        assert run(c, b)["status"] == "failed"


def test_url_token_and_binding_internal_identity_mismatch_rejected():
    c, b = case(); b["application_url"] += "?token=private"
    assert run(c, b)["status"] == "failed"
    c, b = case(); b["context"]["position_ref"] = "another"
    assert run(c, b)["status"] == "failed"


def test_revision_stable_on_recapture_but_changes_with_constraints_and_branches():
    c, b = case(); first = run(c, b)["request"]["snapshot"]
    c["observed_at"] = (NOW + timedelta(seconds=1)).isoformat(); c["capture_ref"] = "next-capture"
    second = run(reseal(c), b, now=NOW + timedelta(seconds=1))["request"]["snapshot"]
    assert first["form_revision"] == second["form_revision"]
    assert first["content_sha256"] != second["content_sha256"]
    c["stages"][0]["fields"][0]["html_maxlength"] = 300
    changed = run(reseal(c), b, now=NOW + timedelta(seconds=1))["request"]["snapshot"]
    assert first["form_revision"] != changed["form_revision"]


def test_unreviewed_current_snapshot_and_old_draft_are_not_approved():
    c, b = case(); snap = run(c, b)["request"]["snapshot"]
    b["context"].update(current_form_revision=snap["form_revision"], current_form_sha256=snap["content_sha256"])
    assert run(c, b)["preflight"]["status"] == "needs_review"
    b["context"].update(observation_accepted=True, coverage_verified=True,
        verified_evidence_refs=[e["evidence_ref"] for e in snap["evidence"]],
        verified_field_refs=[f["field_ref"] for f in snap["fields"]])
    result = run(c, b, draft_bindings=[{"draft_ref": "draft", "form_revision": "old",
        "form_sha256": "a" * 64, "field_ref": field_ref("essay", "motivation")}])
    assert result["preflight"]["form_ready_for_drafting"] is False
    assert result["preflight"]["draft_checks"][0]["status"] == "needs_reconfirmation"
    b["context"]["current_form_revision"] = "newer"
    assert run(c, b)["preflight"]["status"] == "stale_form"


def test_oversized_naive_time_and_null_inputs_fail_closed():
    c, b = case()
    assert run(c, b, now=NOW.replace(tzinfo=None))["status"] == "failed"
    assert run(None, b)["status"] == "failed"
    c["extra"] = "x" * 2_000_000
    assert run(c, b)["status"] == "failed"
