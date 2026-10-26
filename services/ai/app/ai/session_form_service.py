"""중앙 연결 조회 → 인증 관찰 검증의 소비 흐름. 실제 HTTP 라우터/runner 등록은 제공자 인계 후다."""

from .form_binding_client import BindingError, load_binding
from .session_form import bind_session_form


def prepare_for_application(capture, *, application_ref, principal_id, runner_job_ref,
                            endpoint, token, now, client=None, draft_bindings=None):
    """application/principal/job은 인증된 서버 작업에서 가져온다. capture 값으로 대체하지 않는다."""
    try:
        binding = load_binding(application_ref, endpoint=endpoint, token=token, principal_id=principal_id,
                               runner_job_ref=runner_job_ref, now=now, client=client)
    except BindingError as exc:
        return {"status": "needs_binding", "issues": [str(exc)], "request": None, "preflight": None,
                "stored": False, "generation_authorized": False, "submission_allowed": False}
    result = bind_session_form(capture, binding.model_dump(), principal_id=principal_id,
                              runner_job_ref=runner_job_ref, now=now, draft_bindings=draft_bindings)
    if result["status"] == "prepared":
        result.update(binding_ref=binding.binding_ref, binding_revision=binding.binding_revision)
    return result
