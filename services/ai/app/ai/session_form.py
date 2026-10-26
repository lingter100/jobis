"""인증 관찰을 기존 사전검사에 연결한다. 중앙 원장·로그인·검수 상태를 생성하지 않는다."""

import json
from datetime import datetime

from pydantic import ValidationError

from .form_contract import FormRequest, form_sha256
from .form_preflight import assess_form
from .intake_contract import aware_time, canonical_sha256, text_sha256
from .session_form_contract import CentralFormBinding, SessionFormCapture


def field_ref(stage: str, control: str) -> str:
    return "field-" + canonical_sha256([stage, control])


def bind_session_form(capture: dict, binding: dict, *, principal_id: str, runner_job_ref: str,
                      now: datetime, draft_bindings: list | None = None) -> dict:
    """principal/job은 인증된 실행 문맥에서 전달한다. 외부 요청 본문을 복사하면 안 된다.

    snapshot은 중앙 저장/검수 대상이다. 반환 자체는 저장 영수증이 아니다.
    최신 중앙 context가 별도로 확인한 경우에만 기존 assess_form이 준비 여부를 판정한다.
    """
    result = {"status": "failed", "issues": ["INVALID_SESSION_FORM"], "request": None,
              "preflight": None, "stored": False, "generation_authorized": False,
              "submission_allowed": False}

    def stop(status, code):
        result.update(status=status, issues=[code])
        return result

    try:
        if (len(json.dumps(capture, ensure_ascii=False, allow_nan=False).encode()) > 2_000_000
                or len(json.dumps(binding, ensure_ascii=False, allow_nan=False).encode()) > 500_000):
            return result
        c, b = SessionFormCapture.model_validate(capture), CentralFormBinding.model_validate(binding)
        if not isinstance(now, datetime) or now.tzinfo is None or now.utcoffset() is None:
            return result
        if principal_id != b.application.owner_id or c.owner_id != principal_id:
            return stop("forbidden", "FORM_OWNER_MISMATCH")
        if runner_job_ref != b.runner_job_ref or c.runner_job_ref != runner_job_ref:
            return stop("forbidden", "RUNNER_JOB_MISMATCH")
        if c.session_ref != b.session_ref:
            return stop("forbidden", "SITE_SESSION_MISMATCH")
        if not aware_time(b.issued_at) <= now < aware_time(b.expires_at):
            return stop("needs_binding", "CENTRAL_BINDING_EXPIRED")
        if not aware_time(b.issued_at) <= aware_time(c.observed_at) <= now:
            return stop("needs_form", "OBSERVATION_OUTSIDE_BINDING")
        if any(getattr(c, k) != getattr(b, k)
               for k in ("source_key", "source_position_key", "application_url")):
            return stop("needs_binding", "SOURCE_POSITION_MISMATCH")
        choices = lambda items: {s.key: s.value for s in items}
        if choices(c.selections) != choices(b.selections):
            return stop("needs_form", "SELECTED_BRANCH_CHANGED")
        if c.access != "authenticated":
            return stop("needs_auth" if c.access == "needs_auth" else "needs_form", "FORM_" + c.access.upper())
        if any("PASSWORD_CONTROL_PRESENT" in s.unread_reasons for s in c.stages):
            return stop("needs_auth", "AUTHENTICATION_PAGE_OBSERVED")

        stages = {s.stage_ref for s in c.stages}
        if not stages <= set(b.expected_stage_refs):
            return stop("needs_form", "UNEXPECTED_FORM_STAGE")
        reasons = set(c.unread_reasons)
        if stages != set(b.expected_stage_refs):
            reasons.add("STAGES_NOT_OBSERVED")
        fields, evidence, lines = [], [], []
        offset = 0
        for stage in c.stages:
            reasons.update(stage.unread_reasons)
            if not stage.form_present:
                reasons.add("FORM_NOT_PRESENT")
            for f in stage.fields:
                ref = field_ref(stage.stage_ref, f.control_ref)
                ev = "ev-" + ref.removeprefix("field-")
                # 원문 label과 별도로 속성 관찰을 명시한다. 입력 value/답변은 계약에 없다.
                text = f.label + "\n" + json.dumps(f.model_dump(exclude={"label"}), ensure_ascii=False, sort_keys=True)
                lines.append(text)
                evidence.append({"evidence_ref": ev, "document_id": "form-metadata", "start": offset,
                                 "end": offset + len(f.label), "quote": f.label})
                offset += len(text) + 1
                kind = b.field_kinds.get(ref, "other")
                # 관찰 단계에서는 의미/계산 규칙을 만들어내지 않는다. 별도 중앙 검수는 필요하다.
                unknown = {"state": "unknown", "value": None, "evidence_refs": []}
                fields.append({"field_ref": ref, "kind": kind, "label": f.label, "evidence_refs": [ev],
                    "applies": dict(unknown), "required": dict(unknown),
                    "length": {"state": "unknown", "min_length": None, "max_length": None, "unit": None,
                               "count_spaces": None, "encoding": None, "counting_rule": None, "evidence_refs": []}
                              if kind == "essay" else None,
                    "attachment": {"state": "unknown", "extensions": None, "max_bytes": None, "evidence_refs": []}
                                  if kind == "attachment" else None})
        reasons.add("FIELD_SEMANTICS_NOT_REVIEWED")
        text = "\n".join(lines)
        snap = {"posting_ref": b.application.posting_ref, "position_ref": b.application.position_ref,
            "branch_ref": b.application.branch_ref, "scope": "application_form", "visibility": "private",
            "owner_id": principal_id, "observed_at": c.observed_at, "access": "readable", "completeness": "partial",
            "unread_reasons": sorted(reasons), "documents": [{"document_id": "form-metadata", "text": text,
                "sha256": text_sha256(text)}], "evidence": evidence, "fields": fields}
        # 시각/캡처 ID를 제외하되 직무·분기·선택·단계·제약 변화는 버전에 반영한다.
        snap["form_revision"] = canonical_sha256({"binding_revision": b.binding_revision,
            "selections": sorted((s.key, s.value) for s in c.selections),
            "stages": [s.model_dump() for s in c.stages],
            "snapshot": {k: v for k, v in snap.items() if k != "observed_at"}})
        snap["content_sha256"] = form_sha256(snap)
        request = FormRequest.model_validate({"contract_version": "form-preflight.v1",
            "application": b.application.model_dump(), "snapshot": snap,
            "draft_bindings": [] if draft_bindings is None else draft_bindings}).model_dump()
        preflight = assess_form(request, b.context.model_dump(), now=now)
        result.update(status="prepared", issues=sorted(reasons), request=request, preflight=preflight)
        return result
    except (ValidationError, ValueError, TypeError, KeyError, RecursionError, OverflowError):
        return result
