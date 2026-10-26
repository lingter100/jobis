import json

import httpx
import pytest

from app.ai.form_store import StoreError, store_observation
from tests.ai.test_form_observation import observation

ENDPOINT = "https://central.example/internal/application-form-observations"


def test_store_requires_matching_receipt_and_full_readback():
    sample = observation()
    requests = []

    def handler(request):
        requests.append(request)
        assert request.headers["Authorization"] == "Bearer synthetic-test-only"
        if request.method == "POST":
            assert request.headers["Idempotency-Key"] == sample.observation_sha256
            assert json.loads(request.content) == sample.model_dump()
            return httpx.Response(
                201, json={"status": "stored", "observationId": "42", "observationSha256": sample.observation_sha256}
            )
        assert str(request.url) == ENDPOINT + "/42"
        return httpx.Response(200, json={"observationId": "42", "observation": sample.model_dump()})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = store_observation(sample, endpoint=ENDPOINT, token="synthetic-test-only", client=client)
    assert len(requests) == 2 and result["readbackVerified"] and not result["reviewApproved"]


@pytest.mark.parametrize(
    "status,code",
    [
        (401, "STORE_AUTH_REJECTED"),
        (403, "STORE_AUTH_REJECTED"),
        (404, "STORE_API_NOT_AVAILABLE"),
        (405, "STORE_API_NOT_AVAILABLE"),
        (409, "STORE_CONFLICT"),
        (500, "STORE_OUTCOME_UNKNOWN"),
        (302, "STORE_OUTCOME_UNKNOWN"),
    ],
)
def test_failed_store_never_claims_saved(status, code):
    with (
        httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(status, text="private-error"))) as client,
        pytest.raises(StoreError, match=code) as result,
    ):
        store_observation(observation(), endpoint=ENDPOINT, token="synthetic", client=client)
    assert "private-error" not in str(result.value)


@pytest.mark.parametrize("mode", ["receipt_hash", "foreign_id", "missing_readback", "changed_readback", "not_json"])
def test_receipt_or_readback_mismatch_is_not_store_success(mode):
    sample = observation()

    def handler(request):
        if request.method == "POST":
            return httpx.Response(
                201,
                json={
                    "status": "stored",
                    "observationId": "../../secret" if mode == "foreign_id" else "42",
                    "observationSha256": "0" * 64 if mode == "receipt_hash" else sample.observation_sha256,
                },
            )
        if mode == "missing_readback":
            return httpx.Response(404)
        if mode == "not_json":
            return httpx.Response(200, text="bad")
        changed = sample.model_dump()
        changed["questions"][0]["label"] = "다른 문항"
        return httpx.Response(200, json={"observationId": "42", "observation": changed})

    with (
        httpx.Client(transport=httpx.MockTransport(handler)) as client,
        pytest.raises(StoreError, match="STORE_READBACK_UNCONFIRMED"),
    ):
        store_observation(sample, endpoint=ENDPOINT, token="synthetic", client=client)


def test_post_timeout_has_unknown_outcome_without_retry():
    seen = []

    def handler(request):
        seen.append(request)
        raise httpx.ReadTimeout("private detail")

    with (
        httpx.Client(transport=httpx.MockTransport(handler)) as client,
        pytest.raises(StoreError, match="STORE_OUTCOME_UNKNOWN"),
    ):
        store_observation(observation(), endpoint=ENDPOINT, token="synthetic", client=client)
    assert len(seen) == 1
