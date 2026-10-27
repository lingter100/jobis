"""직접 만든 합성 인증 폼. 실제 계정·회사·문항·중앙 원장 자료가 아니다."""

from datetime import UTC, datetime

from app.ai.session_form import field_ref
from app.ai.session_form_contract import seal_capture

NOW = datetime(2026, 10, 26, 5, 0, tzinfo=UTC)
URL = "https://careers.example.test/apply/42"


def case():
    capture = {"contract_version": "session-form-capture.v1", "capture_ref": "synthetic-capture",
        "runner_job_ref": "synthetic-run", "owner_id": "user-a", "session_ref": "opaque-session",
        "source_key": "synthetic:42", "source_position_key": "synthetic:42-engineering",
        "application_url": URL, "observed_at": NOW.isoformat(), "access": "authenticated",
        "selections": [{"key": "job", "value": "engineering"}], "unread_reasons": [],
        "stages": [{"stage_ref": "essay", "form_present": True, "unread_reasons": [], "fields": [
            {"control_ref": "motivation", "label": "😀 지원 동기를 작성해 주세요.", "description": "최대 500자",
             "control_type": "textarea", "required": True, "html_maxlength": 500, "choices": []},
            {"control_ref": "project", "label": "😀 지원 동기를 작성해 주세요.", "description": "경험을 작성",
             "control_type": "textarea", "required": None, "html_maxlength": None, "choices": []}]}]}
    app = {"application_ref": "central-application", "owner_id": "user-a", "posting_ref": "central-posting",
           "position_ref": "central-position", "branch_ref": "central-engineering"}
    binding = {"contract_version": "central-form-binding.v1", "binding_ref": "central-binding",
        "binding_revision": "binding-v1", "application": app, "runner_job_ref": capture["runner_job_ref"],
        "session_ref": capture["session_ref"], "source_key": capture["source_key"],
        "source_position_key": capture["source_position_key"], "application_url": URL,
        "issued_at": "2026-10-26T04:59:00+00:00", "expires_at": "2026-10-26T05:04:00+00:00",
        "selections": capture["selections"].copy(), "expected_stage_refs": ["essay"],
        "field_kinds": {field_ref("essay", "motivation"): "essay"},
        "context": {"principal_id": "user-a", "application_ref": app["application_ref"],
            "posting_ref": app["posting_ref"], "position_ref": app["position_ref"], "branch_ref": app["branch_ref"],
            "current_form_revision": None, "current_form_sha256": None, "observation_accepted": False,
            "coverage_verified": False, "verified_evidence_refs": [], "verified_field_refs": []}}
    return seal_capture(capture).model_dump(), binding
