"""기존 검색 순위를 소비하는 명시 조건 추천. 파일·네트워크·모델 호출 없는 순수 함수."""

import json
from datetime import datetime

from pydantic import ValidationError

from .intake_contract import aware_time
from .recommendation_contract import Profile, RecommendationContext, RecommendationRequest

MAX_INPUT_BYTES = 2_000_000


def _condition(condition, fact):
    check = {
        "condition_id": condition.condition_id,
        "field": condition.field,
        "state": "unknown",
        "code": "CONDITION_UNCONFIRMED",
        "evidence_refs": [],
    }
    if fact is None or fact.state != "known" or not fact.semantic_verified:
        return check
    check["evidence_refs"] = list(fact.evidence_refs)
    if set(condition.allowed_values) & set(fact.values):
        check.update(state="matched", code="CONDITION_MATCHED")
    elif fact.complete:
        check.update(state="mismatched", code="CONDITION_MISMATCHED")
    return check


def _instant(fact):
    if fact.state == "known" and fact.semantic_verified and fact.precision == "instant":
        return aware_time(fact.value)
    return None


def _assess(candidate, conditions, now):
    row = {
        "candidate_id": candidate.candidate_id,
        "posting_ref": candidate.posting_ref,
        "position_ref": candidate.position_ref,
        "snapshot_id": candidate.snapshot_id,
        "input_sha256": candidate.input_sha256,
        "source_rank": candidate.source_rank,
        "status": "excluded",
        "reasons": [],
        "condition_checks": [],
        "eligibility": "not_assessed",
        "draft_ready": False,
    }

    def reason(code, refs=()):
        row["reasons"].append({"code": code, "evidence_refs": list(refs)})

    # 승인 여부는 호출 계층이 확인한다. intake의 candidate_valid를 게시 승인으로 쓰지 않는다.
    if candidate.visibility != "public":
        reason("NOT_PUBLIC")
    if candidate.publication_state != "approved":
        reason("NOT_APPROVED")
    if (
        candidate.snapshot_id != candidate.current_snapshot_id
        or candidate.input_sha256 != candidate.current_input_sha256
    ):
        reason("STALE_INPUT")
    if row["reasons"]:
        return row

    opens, closes = _instant(candidate.opens_at), _instant(candidate.closes_at)
    if candidate.availability == "closed":
        reason("CLOSED")
        return row
    if opens is not None and closes is not None and opens >= closes:
        reason("SCHEDULE_CONFLICT")
        return row
    if closes is not None and now >= closes:
        reason("DEADLINE_PASSED", candidate.closes_at.evidence_refs)
        return row
    if opens is not None and now < opens:
        reason("NOT_OPEN_YET", candidate.opens_at.evidence_refs)
        return row

    checks = [_condition(c, candidate.facts.get(c.field)) for c in conditions]
    row["condition_checks"] = checks
    if any(c["state"] == "mismatched" for c in checks):
        reason("REQUIRED_CONDITION_MISMATCH")
        return row

    needs_confirmation = any(c["state"] == "unknown" for c in checks)
    # 날짜만 있는 마감에 임의 시간대를 붙이거나 23:59를 생성하지 않는다.
    if closes is None:
        reason("DEADLINE_UNCONFIRMED")
        needs_confirmation = True
    else:
        reason("DEADLINE_NOT_PASSED", candidate.closes_at.evidence_refs)
    if candidate.availability != "open":
        reason("AVAILABILITY_UNCONFIRMED")
        needs_confirmation = True
    if candidate.opens_at.state == "conflicting" or (candidate.opens_at.state == "known" and opens is None):
        reason("OPENING_UNCONFIRMED")
        needs_confirmation = True
    row["status"] = "needs_confirmation" if needs_confirmation else "matches_requested_conditions"
    return row


def recommend(request: dict, context: dict, *, now: datetime) -> dict:
    """context는 신뢰한 서버가 공급해야 한다. 소유·revision 대조는 HTTP 인증이 아니다.

    결과의 제외 사유까지 내부 소비용이다. 사용자 화면에는 별도 계약으로 필요한 항목만 전달한다.
    """
    result = {
        "contract_version": "recommendation-cpu.v1",
        "status": "failed",
        "code": "INVALID_REQUEST",
        "items": [],
        "excluded": [],
        "scope": "supplied_candidates",
    }
    try:
        if not isinstance(request, dict) or not isinstance(context, dict):
            return result
        if len(json.dumps(context, ensure_ascii=False, allow_nan=False).encode("utf-8")) > 4096:
            return result
        ctx = RecommendationContext.model_validate(context)
        profile = Profile.model_validate(request.get("profile"))
        # 순위·공고 처리 전에 개인 자료 소유와 현재 버전을 확인한다.
        if profile.owner_id != ctx.principal_id or profile.profile_id != ctx.profile_id:
            result.update(status="forbidden", code="PROFILE_ACCESS_DENIED")
            return result
        if profile.revision != ctx.current_profile_revision:
            result.update(status="stale_profile", code="PROFILE_REVISION_CHANGED")
            return result
        if len(json.dumps(request, ensure_ascii=False, allow_nan=False).encode("utf-8")) > MAX_INPUT_BYTES:
            return result
        req = RecommendationRequest.model_validate(request)
        if not isinstance(now, datetime) or now.tzinfo is None or now.utcoffset() is None:
            return result
        if not req.profile.conditions:
            result.update(status="needs_profile", code="EXPLICIT_CONDITIONS_REQUIRED")
            return result
        candidates = sorted(req.candidates, key=lambda c: c.source_rank)
        eligible = []
        for candidate in candidates:
            assessed = _assess(candidate, req.profile.conditions, now)
            if assessed["status"] == "excluded":
                result["excluded"].append(assessed)
            else:
                eligible.append(assessed)
        result.update(
            status="ok" if eligible else "empty",
            code=None,
            profile_id=profile.profile_id,
            profile_revision=profile.revision,
            evaluated_at=now.isoformat(),
            retrieval_method=req.retrieval_method,
            items=eligible[: req.limit],
            counts={
                "supplied": len(candidates),
                "excluded": len(result["excluded"]),
                "eligible_in_supplied_candidates": len(eligible),
                "returned": min(len(eligible), req.limit),
            },
        )
        return result
    except (ValidationError, ValueError, TypeError, RecursionError, OverflowError):
        # Pydantic 예외는 입력값을 포함할 수 있어 응답·로그로 내보내지 않는다.
        result.update(status="failed", code="INVALID_REQUEST", items=[], excluded=[])
        return result
