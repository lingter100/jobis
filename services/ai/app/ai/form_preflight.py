"""관찰된 문항의 준비 상태만 판정한다. 네트워크·GPU·파일·저장·생성을 하지 않는다."""

import json
from datetime import datetime

from pydantic import ValidationError

from .form_contract import ApplicationRef, FormContext, FormRequest, form_sha256
from .intake_contract import aware_time, text_sha256

MAX_INPUT_BYTES = 2_000_000


def _known(rule, verified):
    return rule.state == "known" and bool(rule.evidence_refs) and set(rule.evidence_refs) <= verified


def _field(field, verified, verified_fields):
    row = {"field_ref": field.field_ref, "kind": field.kind, "status": "needs_confirmation", "issues": []}
    if field.field_ref not in verified_fields or not set(field.evidence_refs) <= verified:
        row["issues"].append("FIELD_UNVERIFIED")
    if not _known(field.applies, verified):
        row["issues"].append("BRANCH_APPLICABILITY_UNCONFIRMED")
    elif field.applies.value is False and not row["issues"]:
        row["status"] = "not_applicable"
        return row
    if not _known(field.required, verified):
        row["issues"].append("REQUIRED_UNCONFIRMED")
    if field.kind == "other":
        row["issues"].append("FIELD_KIND_UNCONFIRMED")
    if field.length is not None:
        rule = field.length
        if rule.state not in {"specified", "unlimited"} or not set(rule.evidence_refs) <= verified:
            row["issues"].append("LENGTH_UNCONFIRMED")
        elif rule.state == "specified":
            if rule.max_length is None:
                row["issues"].append("MAX_LENGTH_UNCONFIRMED")
            elif rule.max_length == 0:
                row["issues"].append("ZERO_LENGTH_LIMIT")
            if rule.unit is None or rule.count_spaces is None or rule.counting_rule is None:
                row["issues"].append("COUNTING_RULE_UNCONFIRMED")
            if rule.unit == "bytes" and rule.encoding is None:
                row["issues"].append("ENCODING_UNCONFIRMED")
    if field.attachment is not None:
        rule = field.attachment
        if not _known(rule, verified) or not rule.extensions or rule.max_bytes is None:
            row["issues"].append("ATTACHMENT_CONSTRAINTS_UNCONFIRMED")
        elif rule.max_bytes == 0:
            row["issues"].append("ZERO_ATTACHMENT_LIMIT")
    if not row["issues"]:
        row["status"] = "confirmed"
    # 동의 내용을 읽었다는 사실은 체크·서명·제출 권한이 아니다.
    if field.kind == "consent":
        row["issues"].append("USER_ACTION_REQUIRED")
    return row


def assess_form(request: dict, context: dict, *, now: datetime) -> dict:
    """context는 권한 있는 서버의 현재 관찰 상태다. 이 함수 자체는 인증을 제공하지 않는다."""
    result = {
        "contract_version": "form-preflight.v1",
        "status": "failed",
        "issues": ["INVALID_REQUEST"],
        "fields": [],
        "eligible_question_refs": [],
        "draft_checks": [],
        "form_ready_for_drafting": False,
        "generation_authorized": False,
        "submission_allowed": False,
        "training_allowed": False,
    }

    def stop(status, code):
        result.update(status=status, issues=[code])
        return result

    try:
        if not isinstance(request, dict) or not isinstance(context, dict):
            return result
        if len(json.dumps(context, ensure_ascii=False, allow_nan=False).encode("utf-8")) > 500_000:
            return result
        ctx = FormContext.model_validate(context)
        app = ApplicationRef.model_validate(request.get("application"))
        if app.owner_id != ctx.principal_id or app.application_ref != ctx.application_ref:
            return stop("forbidden", "APPLICATION_ACCESS_DENIED")
        if any(getattr(app, k) != getattr(ctx, k) for k in ("posting_ref", "position_ref", "branch_ref")):
            return stop("needs_form", "APPLICATION_TARGET_CHANGED")
        if len(json.dumps(request, ensure_ascii=False, allow_nan=False).encode("utf-8")) > MAX_INPUT_BYTES:
            return result
        req = FormRequest.model_validate(request)
        if not isinstance(now, datetime) or now.tzinfo is None or now.utcoffset() is None:
            return result
        snap = req.snapshot
        if snap is None:
            return stop("needs_form", "FORM_NOT_OBSERVED")
        if snap.visibility == "private" and snap.owner_id != ctx.principal_id:
            return stop("forbidden", "FORM_ACCESS_DENIED")
        if any(getattr(snap, k) != getattr(ctx, k) for k in ("posting_ref", "position_ref", "branch_ref")):
            return stop("needs_form", "FORM_TARGET_CHANGED")
        if snap.scope != "application_form":
            return stop("needs_form", "POSTING_IS_NOT_FORM")
        if ctx.current_form_revision is None:
            return stop("needs_form", "CURRENT_FORM_UNCONFIRMED")
        if snap.form_revision != ctx.current_form_revision or snap.content_sha256 != ctx.current_form_sha256:
            return stop("stale_form", "FORM_VERSION_CHANGED")
        if form_sha256(snap.model_dump()) != snap.content_sha256:
            return stop("failed", "FORM_HASH_MISMATCH")
        if aware_time(snap.observed_at) > now:
            return stop("failed", "OBSERVATION_IN_FUTURE")
        if snap.access != "readable":
            return stop("needs_auth" if snap.access == "requires_auth" else "needs_form", "FORM_" + snap.access.upper())
        if not ctx.observation_accepted:
            return stop("needs_review", "OBSERVATION_UNVERIFIED")
        docs = {d.document_id: d for d in snap.documents}
        if any(text_sha256(d.text) != d.sha256 for d in snap.documents):
            return stop("failed", "DOCUMENT_HASH_MISMATCH")
        for evidence in snap.evidence:
            text = docs[evidence.document_id].text
            if evidence.end > len(text) or text[evidence.start : evidence.end] != evidence.quote:
                return stop("failed", "EVIDENCE_SPAN_MISMATCH")
        evidence_ids = {e.evidence_ref for e in snap.evidence}
        verified = set(ctx.verified_evidence_refs)
        verified_fields = set(ctx.verified_field_refs)
        if not verified <= evidence_ids or not verified_fields <= {f.field_ref for f in snap.fields}:
            return stop("failed", "REVIEW_EVIDENCE_MISMATCH")
        rows = [_field(field, verified, verified_fields) for field in snap.fields]
        by_ref = {row["field_ref"]: row for row in rows}
        eligible = [row["field_ref"] for row in rows if row["kind"] == "essay" and row["status"] == "confirmed"]
        uncertain = any(row["status"] == "needs_confirmation" for row in rows)
        complete = snap.completeness == "complete" and ctx.coverage_verified
        result.update(
            form_revision=snap.form_revision,
            form_sha256=snap.content_sha256,
            observed_at=snap.observed_at,
            fields=rows,
            eligible_question_refs=eligible,
            issues=[],
        )
        if not complete:
            result["issues"].append("FORM_COVERAGE_INCOMPLETE")
        if uncertain:
            result["issues"].append("FIELD_RULES_UNCONFIRMED")
        if not complete:
            result["status"] = "partial" if eligible else "needs_form"
        elif uncertain:
            result["status"] = "needs_confirmation"
        else:
            result.update(status="ready" if eligible else "no_questions", form_ready_for_drafting=True)
        for draft in req.draft_bindings:
            current = (
                draft.form_revision == snap.form_revision
                and draft.form_sha256 == snap.content_sha256
                and draft.field_ref in by_ref
                and draft.field_ref in eligible
            )
            result["draft_checks"].append(
                {
                    "draft_ref": draft.draft_ref,
                    "field_ref": draft.field_ref,
                    "status": "current_form_binding" if current else "needs_reconfirmation",
                    "answer_validated": False,
                }
            )
        return result
    except (ValidationError, ValueError, TypeError, RecursionError, OverflowError):
        # 검증 예외에는 개인 원문이 포함될 수 있어 외부 응답·로그에 노출하지 않는다.
        result.update(fields=[], eligible_question_refs=[], draft_checks=[], form_ready_for_drafting=False)
        return stop("failed", "INVALID_REQUEST")
