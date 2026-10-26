"""실제 외부 호출 없이 작업 임대·결과 소실·원문 인증 분리를 검증한다."""
import json

import httpx
import pytest

from app.ai.form_check_worker import FormCheckWorker, configured_worker
from app.ai.greenhouse_form import ObservationError
from tests.ai.test_form_observation import URL, observation

ENDPOINT = "https://central.invalid/internal/application-form-observations"
TOKEN = "synthetic-worker-token-not-a-secret-12345"
JOB = {"status": "claimed", "jobId": "a" * 64, "leaseToken": "11111111-1111-4111-8111-111111111111",
       "applicationUrl": URL, "attempt": 1}


def test_worker_collects_without_credentials_and_reads_back():
    result = observation()
    calls = []
    sources = []

    def handler(request):
        calls.append(request)
        assert request.headers["Authorization"] == "Bearer " + TOKEN
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json=JOB)
        if request.url.path.endswith("/complete"):
            assert json.loads(request.content) == result.model_dump()
            assert request.headers["Idempotency-Key"] == result.observation_sha256
            return httpx.Response(200, json={"status": "stored", "observationId": result.observation_sha256,
                                             "observationSha256": result.observation_sha256})
        return httpx.Response(200, json={"observationId": result.observation_sha256, "observation": result.model_dump()})

    def observer(url):
        sources.append(url)  # 중앙 client나 token 인수가 없음을 확인한다.
        return result
    worker = FormCheckWorker(ENDPOINT, TOKEN, client=httpx.Client(transport=httpx.MockTransport(handler)), observer=observer)
    assert worker.step() == "stored"
    assert sources == [URL] and len(calls) == 3


def test_lost_completion_reuses_identical_bytes_without_collecting_again():
    result = observation()
    bodies = []
    count = []
    def handler(request):
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json=JOB)
        if request.url.path.endswith("/complete"):
            bodies.append(request.content)
            if len(bodies) == 1:
                raise httpx.ReadTimeout("synthetic response loss")
            return httpx.Response(200, json={"status": "stored", "observationId": result.observation_sha256,
                                             "observationSha256": result.observation_sha256})
        return httpx.Response(200, json={"observation": result.model_dump()})
    def observer(url):
        count.append(url)
        return result
    worker = FormCheckWorker(ENDPOINT, TOKEN, client=httpx.Client(transport=httpx.MockTransport(handler)), observer=observer)
    assert worker.step() == "stored"
    assert len(count) == 1 and len(bodies) == 2 and bodies[0] == bodies[1]


@pytest.mark.parametrize("code", ["SOURCE_AUTH_REQUIRED", "SOURCE_UNAVAILABLE", "private error content"])
def test_failure_reports_only_safe_code(code):
    reports = []
    def handler(request):
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json=JOB)
        reports.append(json.loads(request.content))
        return httpx.Response(200, json={"status": "failed"})
    def observer(url):
        raise ObservationError(code)
    worker = FormCheckWorker(ENDPOINT, TOKEN, client=httpx.Client(transport=httpx.MockTransport(handler)), observer=observer)
    assert worker.step() == "failed"
    assert reports == [{"code": code if code.isupper() else "WORKER_FAILED"}]


def test_expired_lease_does_not_loop_or_refetch():
    requests = []
    def handler(request):
        requests.append(request)
        return httpx.Response(200, json=JOB) if request.url.path.endswith("/claim") else httpx.Response(409)
    worker = FormCheckWorker(ENDPOINT, TOKEN, client=httpx.Client(transport=httpx.MockTransport(handler)), observer=lambda url: observation())
    assert worker.step() == "completion_rejected" and len(requests) == 2


def test_bad_central_claim_cannot_fetch_arbitrary_url():
    calls = []
    def handler(request):
        return httpx.Response(200, json={**JOB, "applicationUrl": "http://127.0.0.1/private"})
    worker = FormCheckWorker(ENDPOINT, TOKEN, client=httpx.Client(transport=httpx.MockTransport(handler)), observer=lambda url: calls.append(url))
    assert worker.step() == "failed" and not calls


def test_idle_or_disabled_does_not_collect(monkeypatch):
    monkeypatch.delenv("FORM_CHECK_WORKER_ENABLED", raising=False)
    assert configured_worker() is None
    worker = FormCheckWorker(ENDPOINT, TOKEN, client=httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json={"status": "idle"}))), observer=lambda url: pytest.fail("idle fetch"))
    assert worker.step() == "idle"


@pytest.mark.parametrize("endpoint", ["http://central.invalid/internal/application-form-observations", ENDPOINT + "?secret=x", "https://user@central.invalid/internal/application-form-observations", ENDPOINT + "/"])
def test_config_does_not_allow_token_redirect_targets(endpoint):
    with pytest.raises(ValueError):
        FormCheckWorker(endpoint, TOKEN)
