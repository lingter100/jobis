"""양식 필드에 허용 자료의 값을 제안한다. 조회·추론·브라우저 입력·제출은 하지 않는다."""

import json
from datetime import datetime

from pydantic import ValidationError

from .field_mapping_contract import MappingContext, MappingRequest, material_sha256
from .form_preflight import assess_form


def _length(value, rule, policy):
    if rule.state == "unlimited":
        return None, None
    if policy is None:
        return None, "COUNTING_POLICY_UNVERIFIED"
    byte_mode = policy.mode == "utf8_bytes"
    if (rule.unit == "bytes") != byte_mode or rule.unit not in {"characters", "bytes"}:
        return None, "COUNTING_POLICY_MISMATCH"
    if byte_mode and rule.encoding not in {"utf-8", "UTF-8"}:
        return None, "COUNTING_POLICY_MISMATCH"
    if rule.count_spaces != (policy.whitespace == "preserve"):
        return None, "COUNTING_POLICY_MISMATCH"
    counted = value
    if policy.whitespace == "exclude_ascii_space":
        counted = value.replace(" ", "")
    elif policy.whitespace == "exclude_unicode_whitespace":
        counted = "".join(c for c in value if not c.isspace())
    if policy.mode == "unicode_code_points":
        count = len(counted)
    elif byte_mode:
        count = len(counted.encode("utf-8"))
    else:
        count = len(counted.encode("utf-16-le")) // 2
    if (rule.min_length is not None and count < rule.min_length) or count > rule.max_length:
        return count, "LENGTH_OUT_OF_RANGE"
    return count, None


def _map_field(field, checked, refs, materials, ctx, req):
    row = {
        "field_ref": field.field_ref,
        "kind": field.kind,
        "status": "needs_review",
        "issues": list(checked["issues"]),
        "value": None,
        "file": None,
        "source": None,
        "form_evidence_refs": list(field.evidence_refs),
    }

    def stop(status, code):
        row.update(status=status, issues=[code])
        return row

    if checked["status"] == "not_applicable":
        row.update(status="not_applicable", issues=[])
        return row
    if field.kind == "consent":
        return stop("needs_user_action", "USER_ACTION_REQUIRED")
    if checked["status"] != "confirmed":
        return row
    if len(refs) > 1:
        return stop("conflicting", "MULTIPLE_CANDIDATES")
    if not refs:
        return stop("missing" if field.required.value else "optional_empty", "MATERIAL_MISSING")
    material = materials[refs[0]]
    if (field.field_ref, material.material_ref) not in {(b.field_ref, b.material_ref) for b in ctx.verified_bindings}:
        return stop("needs_review", "BINDING_UNVERIFIED")
    expected = {"profile": "profile", "essay": "answer", "attachment": "file"}.get(field.kind)
    if material.kind != expected:
        return stop("needs_review", "MATERIAL_KIND_MISMATCH")
    if material.kind == "answer":
        binding = material.answer_binding
        snap = req.form.snapshot
        if (
            material.answer_application_ref != ctx.form.application_ref
            or binding.form_revision != snap.form_revision
            or binding.form_sha256 != snap.content_sha256
            or binding.field_ref != field.field_ref
        ):
            return stop("needs_review", "ANSWER_BINDING_CHANGED")
    if material.kind != "file" and (
        material.value is None or isinstance(material.value, str) and not material.value.strip()
    ):
        return stop("missing" if field.required.value else "optional_empty", "VALUE_MISSING")
    if material.kind == "answer":
        policy = next((p for p in ctx.length_policies if p.field_ref == field.field_ref), None)
        count, issue = _length(material.value, field.length, policy)
        row["measured_length"] = count
        if issue:
            return stop("needs_review", issue)
    if material.kind == "file":
        file = material.file
        rule = field.attachment
        # 확장자는 계약상 점 없는 이름이다. 다른 표기를 추측해서 바꾸지 않는다.
        if file.extension.casefold() not in {ext.casefold() for ext in rule.extensions}:
            return stop("needs_review", "FILE_EXTENSION_NOT_ALLOWED")
        if file.size_bytes == 0 or file.size_bytes > rule.max_bytes:
            return stop("needs_review", "FILE_SIZE_NOT_ALLOWED")
    row.update(
        status="mapped",
        issues=[],
        value=material.value,
        file=material.file.model_dump() if material.file is not None else None,
        source={
            "material_ref": material.material_ref,
            "revision": material.revision,
            "sha256": material_sha256(material.model_dump()),
            "evidence_refs": list(material.evidence_refs),
        },
    )
    return row


def map_fields(request: dict, context: dict, *, now: datetime) -> dict:
    """모든 결과는 검토용 제안이다. context는 인증된 서버의 독립 조회 결과여야 한다."""
    result = {
        "contract_version": "field-mapping.v1",
        "status": "failed",
        "issues": ["INVALID_REQUEST"],
        "fields": [],
        "mapping_complete": False,
        "input_authorized": False,
        "submission_allowed": False,
        "training_allowed": False,
    }

    def stop(status, code):
        result.update(status=status, issues=[code], fields=[], mapping_complete=False)
        return result

    try:
        if not isinstance(request, dict) or not isinstance(context, dict):
            return result
        for value, limit in ((context, 1_000_000), (request, 4_000_000)):
            if len(json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")) > limit:
                return result
        ctx = MappingContext.model_validate(context)
        preflight = assess_form(request.get("form"), ctx.form.model_dump(), now=now)
        if not preflight["fields"] and not preflight["form_ready_for_drafting"]:
            return stop(preflight["status"], preflight["issues"][0])
        req = MappingRequest.model_validate(request)
        materials = {m.material_ref: m for m in req.materials}
        current = {m.material_ref: m for m in ctx.materials}
        # 사용하지 않은 자료도 포함해 전체 권한을 대조한 뒤 값을 반환한다.
        if any(m.owner_id != ctx.form.principal_id or m.material_ref not in current for m in req.materials):
            return stop("forbidden", "MATERIAL_ACCESS_DENIED")
        if any(m.revision != current[m.material_ref].revision for m in req.materials):
            return stop("stale_material", "MATERIAL_VERSION_CHANGED")
        if any(material_sha256(m.model_dump()) != current[m.material_ref].sha256 for m in req.materials):
            return stop("stale_material", "MATERIAL_HASH_CHANGED")
        fields = {f.field_ref: f for f in req.form.snapshot.fields}
        if any(b.field_ref not in fields for b in req.bindings):
            return stop("failed", "FIELD_REF_UNKNOWN")
        if any(b.field_ref not in fields or b.material_ref not in current for b in ctx.verified_bindings):
            return stop("failed", "REVIEW_BINDING_MISMATCH")
        if any(p.field_ref not in fields or fields[p.field_ref].kind != "essay" for p in ctx.length_policies):
            return stop("failed", "COUNTING_FIELD_MISMATCH")
        bindings = {b.field_ref: b.material_refs for b in req.bindings}
        checked = {f["field_ref"]: f for f in preflight["fields"]}
        rows = [
            _map_field(f, checked[f.field_ref], bindings.get(f.field_ref, []), materials, ctx, req)
            for f in fields.values()
        ]
        complete = preflight["form_ready_for_drafting"] and all(
            row["status"] in {"mapped", "optional_empty", "not_applicable"} for row in rows
        )
        result.update(
            status="ready_for_review" if complete else "needs_review",
            issues=list(preflight["issues"]),
            fields=rows,
            mapping_complete=complete,
            form_revision=req.form.snapshot.form_revision,
            form_sha256=req.form.snapshot.content_sha256,
        )
        return result
    except (ValidationError, ValueError, TypeError, RecursionError, OverflowError):
        # 예외의 입력값·개인 본문은 응답이나 로그에 포함하지 않는다.
        return stop("failed", "INVALID_REQUEST")
