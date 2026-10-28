import httpx

from app.ai.session_form_service import prepare_for_application
from tests.ai.session_form_fixtures import NOW, case


def test_resolver_and_projection_connected_without_id_guessing():
    c, b = case()
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, json=b))) as client:
        result = prepare_for_application(c, application_ref="central-application", principal_id="user-a",
            runner_job_ref="synthetic-run", endpoint="https://central.example.test/internal/application-form-bindings",
            token="t" * 32, now=NOW, client=client)
    assert result["status"] == "prepared"
    assert result["binding_ref"] == "central-binding"
    assert result["request"]["snapshot"]["position_ref"] == "central-position"
    assert result["stored"] is False


def test_missing_central_api_has_no_synthetic_binding_or_private_payload():
    c, _ = case()
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(404))) as client:
        result = prepare_for_application(c, application_ref="central-application", principal_id="user-a",
            runner_job_ref="synthetic-run", endpoint="https://central.example.test/internal/application-form-bindings",
            token="t" * 32, now=NOW, client=client)
    assert result["status"] == "needs_binding"
    assert result["issues"] == ["BINDING_NOT_AVAILABLE"]
    assert result["request"] is None
