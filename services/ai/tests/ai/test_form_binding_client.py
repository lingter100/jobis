import json

import httpx
import pytest

from app.ai.form_binding_client import BindingError, load_binding
from tests.ai.session_form_fixtures import NOW, case

ENDPOINT = "https://central.example.test/internal/application-form-bindings"


def load(handler, **kwargs):
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        return load_binding("central-application", endpoint=kwargs.pop("endpoint", ENDPOINT), token="t" * 32,
                            principal_id="user-a", runner_job_ref="synthetic-run", now=NOW, client=client, **kwargs)


def test_load_central_binding_with_exact_request_and_separate_principal():
    _, binding = case()
    def handler(request):
        assert str(request.url) == ENDPOINT + "/central-application"
        assert request.headers["Authorization"] == "Bearer " + "t" * 32
        assert request.method == "GET" and request.content == b""
        return httpx.Response(200, json=binding)
    assert load(handler).application.position_ref == "central-position"


@pytest.mark.parametrize("status,code", [(401, "BINDING_ACCESS_DENIED"), (403, "BINDING_ACCESS_DENIED"),
    (404, "BINDING_NOT_AVAILABLE"), (405, "BINDING_NOT_AVAILABLE"), (501, "BINDING_NOT_AVAILABLE"),
    (500, "BINDING_UNAVAILABLE"), (302, "BINDING_UNAVAILABLE")])
def test_unavailable_or_redirect_is_not_synthetic_success(status, code):
    calls = []
    def handler(request):
        calls.append(request.url)
        return httpx.Response(status, headers={"Location": "https://other.example.test"})
    with pytest.raises(BindingError, match=code):
        load(handler)
    assert len(calls) == 1


@pytest.mark.parametrize("mutation", ["owner", "run", "application", "expired", "malformed", "oversized"])
def test_wrong_central_response_rejected(mutation):
    _, b = case()
    code = "BINDING_ACCESS_DENIED"
    if mutation == "owner":
        b["application"]["owner_id"] = b["context"]["principal_id"] = "user-b"
    if mutation == "run": b["runner_job_ref"] = "wrong"
    if mutation == "application":
        b["application"]["application_ref"] = b["context"]["application_ref"] = "wrong"
    if mutation == "expired":
        b["expires_at"] = NOW.isoformat(); code = "BINDING_EXPIRED"
    if mutation == "malformed": b = {}; code = "BINDING_RESPONSE_INVALID"
    content = json.dumps(b)
    if mutation == "oversized": content = "x" * 500001; code = "BINDING_RESPONSE_INVALID"
    with pytest.raises(BindingError, match=code):
        load(lambda _: httpx.Response(200, content=content))


@pytest.mark.parametrize("endpoint", ["http://central.example.test/internal/application-form-bindings",
    ENDPOINT + "?token=secret", "https://user:pass@central.example.test/internal/application-form-bindings",
    "https://central.example.test/public", ENDPOINT + "\n"])
def test_untrusted_endpoint_fails_before_network(endpoint):
    def no_network(_):
        pytest.fail("network must not be called")
    with pytest.raises(BindingError, match="BINDING_CONFIG_INVALID"):
        load(no_network, endpoint=endpoint)


def test_network_failure_has_no_response_or_token_in_error():
    def handler(request):
        raise httpx.ReadTimeout("SECRET", request=request)
    with pytest.raises(BindingError, match="^BINDING_UNAVAILABLE$"):
        load(handler)
