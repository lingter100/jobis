import json

import httpx

from app.ai.posting_probe import measure


def test_measure_does_not_copy_original_or_questions_into_report():
    def reply(request):
        return httpx.Response(200, json={"positions": [{
            "content": "PRIVATE_ORIGINAL", "questions": ["PRIVATE_QUESTION"], "contentStatus": "empty",
        }]})

    with httpx.Client(transport=httpx.MockTransport(reply), base_url="https://example.test") as client:
        result = measure(client, "/api/v1/job-postings/synthetic")
    assert result["status"] == 200
    assert result["content_states"] == ["empty"]
    assert result["decoded_bytes"] > 0
    assert "PRIVATE" not in json.dumps(result)


def test_measure_keeps_http_failure_distinct_from_empty_success():
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(503)), base_url="https://example.test") as client:
        assert measure(client, "/api/v1/job-postings")["status"] == 503
