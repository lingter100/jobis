import json
from io import BytesIO
from urllib.error import HTTPError

import pytest

from modeling.question_navigation.contract import digest
from modeling.question_navigation.inference import evaluate_case, local_endpoint, messages_for


def case():
    observation = {"text": "협업 경험은 무엇입니까? 1000자 필수", "elements": []}
    return {"id": "synthetic-1", "observation": observation, "source_sha256": digest(observation)}


def response(content, finish="stop"):
    return {"choices": [{"message": {"content": content}, "finish_reason": finish}], "usage": {"completion_tokens": 20}}


def test_incomplete_and_invalid_results_keep_raw():
    raw = '{"status":"observed","questions":[]}'
    row = evaluate_case(case(), "extract", "test", lambda _: response(raw, "length"))
    assert row["status"] == "failed" and row["raw"] == raw
    assert row["error"]["message"] == "INCOMPLETE_GENERATION"
    row = evaluate_case(case(), "extract", "test", lambda _: response("not json"))
    assert row["status"] == "failed" and row["raw"] == "not json"


def test_http_failure_preserves_server_response():
    def request(_):
        raise HTTPError(
            "http://127.0.0.1:8214/v1/chat/completions",
            500,
            "Internal Server Error",
            {},
            BytesIO(b'{"error":"model unavailable"}'),
        )

    row = evaluate_case(case(), "extract", "test", request)
    assert row["status"] == "failed" and row["raw"] is None
    assert row["error"]["http_status"] == 500
    assert row["http_error_body"] == '{"error":"model unavailable"}'


def test_changed_input_and_remote_endpoint_are_rejected_before_inference():
    changed = case()
    changed["observation"]["text"] = "다른 문항"
    with pytest.raises(ValueError, match="SOURCE_HASH_MISMATCH"):
        messages_for(changed, "extract")
    for endpoint in ["https://example.com/v1", "http://user:secret@localhost/v1", "http://127.0.0.1.evil.test/v1"]:
        with pytest.raises(ValueError, match="LOCAL_MODEL_ENDPOINT_REQUIRED"):
            local_endpoint(endpoint)


def test_grounded_output_and_fixed_sampling():
    result = {
        "status": "observed",
        "questions": [
            {
                "text": "협업 경험은 무엇입니까?",
                "max_length": 1000,
                "length_unit": "character",
                "required": True,
                "evidence": case()["observation"]["text"],
            }
        ],
    }

    def request(body):
        assert body["temperature"] == 0 and body["seed"] == 214
        return response(json.dumps(result, ensure_ascii=False))

    row = evaluate_case(case(), "extract", "test", request)
    assert row["status"] == "observed" and row["questions"] == result["questions"]
    assert row["latency_seconds"] >= 0 and row["usage"]["completion_tokens"] == 20


def test_navigation_is_proposal_only_and_write_is_rejected():
    source = case()
    source["observation"]["elements"] = [{"id": 0, "tag": "button", "type": "button", "label": "지원서 저장"}]
    source["source_sha256"] = digest(source["observation"])
    row = evaluate_case(
        source,
        "navigate",
        "test",
        lambda _: response(json.dumps({"action": "click", "element_id": 0, "reason": "문항 조회"})),
    )
    assert row["status"] == "failed" and row["error"]["message"] == "WRITE_ACTION_BLOCKED"


def test_v2_adds_schema_but_does_not_relax_source_validation():
    wrong = {
        "status": "observed",
        "questions": [
            {
                "text": "협업 경험은 무엇입니까?",
                "max_length": 1000,
                "length_unit": "character",
                "required": True,
                "evidence": "원문 인용",
            }
        ],
    }

    def request(body):
        schema = body["response_format"]["json_schema"]["schema"]
        assert schema["additionalProperties"] is False
        assert set(schema["required"]) == {"status", "questions"}
        return response(json.dumps(wrong, ensure_ascii=False))

    row = evaluate_case(case(), "extract", "test", request, "v2")
    assert row["profile"] == "v2" and row["error"]["message"] == "QUESTION_NOT_GROUNDED"
    with pytest.raises(ValueError, match="EVALUATION_CONDITION_INVALID"):
        messages_for(case(), "unsupported", "v2")
