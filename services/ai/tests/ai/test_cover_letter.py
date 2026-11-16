import asyncio
import json
import logging

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import cover_letter
from app.ai.cover_letter import (
    CoverLetterGenerationError,
    CoverLetterGenerationRequest,
    GmsCoverLetterClient,
)
from app.ai.cover_letter_router import router


def request_payload(**overrides):
    payload = {
        "question": "지원 동기와 입사 후 목표를 작성해 주세요.",
        "jobContext": "합성기업 백엔드 개발",
        "maxLength": 80,
        "mode": "draft",
        "currentAnswer": "",
        "experiences": [
            {
                "id": "experience-1",
                "title": "배포 자동화",
                "content": "반복 배포 절차를 자동화했다.",
                "role": "개발 담당",
                "action": "검증 단계를 스크립트로 만들었다.",
                "result": "배포 누락을 줄였다.",
                "skills": ["Python"],
            }
        ],
    }
    payload.update(overrides)
    return payload


def job_posting():
    return {
        "postingId": "posting-1",
        "positionId": "posting-1-1",
        "companyName": "합성기업",
        "postingTitle": "백엔드 개발자 채용",
        "positionTitle": "백엔드 개발",
        "description": "대용량 요청을 안정적으로 처리하는 API를 개발하고 운영합니다.",
        "responsibilities": [],
        "qualifications": [],
        "preferredQualifications": [],
        "keywords": ["백엔드", "Python"],
    }


def response_payload(
    answer,
    *,
    evidence_id="experience-1",
    finish_reason="stop",
    missing_information=None,
    matched_requirement_ids=None,
):
    output = {
        "answer": answer,
        "reasons": ["문항에 맞게 경험과 목표를 연결했습니다."],
        "evidence": [{"experienceId": evidence_id, "usedFacts": ["배포 절차 자동화"]}],
        "matchedJobRequirementIds": matched_requirement_ids or [],
        "missingInformation": missing_information or [],
    }
    status = "completed" if finish_reason == "stop" else "incomplete"
    reason = {
        "length": "max_output_tokens",
        "content_filter": "content_filter",
    }.get(finish_reason)
    return {
        "id": "resp_synthetic",
        "status": status,
        "incomplete_details": {"reason": reason} if reason else None,
        "output": [
            {
                "type": "message",
                "status": "completed",
                "role": "assistant",
                "content": [{"type": "output_text", "text": json.dumps(output)}],
            }
        ],
    }


def test_gms_responses_uses_server_config_structured_output_and_no_store():
    captured = {}

    async def handler(request: httpx.Request):
        captured["calls"] = captured.get("calls", 0) + 1
        captured["url"] = str(request.url)
        captured["authorization"] = request.headers["authorization"]
        captured["payload"] = json.loads(request.content)
        return httpx.Response(200, json=response_payload("가" * 76))

    client = GmsCoverLetterClient(
        "synthetic-gms-key",
        transport=httpx.MockTransport(handler),
    )
    result = asyncio.run(client.generate(CoverLetterGenerationRequest.model_validate(request_payload())))

    assert captured["url"] == "https://gms.ssafy.io/gmsapi/api.openai.com/v1/responses"
    assert captured["authorization"] == "Bearer synthetic-gms-key"
    assert captured["payload"]["model"] == "gpt-6.1-sol"
    assert captured["payload"]["store"] is False
    assert captured["payload"]["max_output_tokens"] == 2_000
    assert captured["payload"]["reasoning"] == {"effort": "low"}
    assert captured["payload"]["text"]["format"]["type"] == "json_schema"
    assert captured["payload"]["text"]["format"]["strict"] is True
    assert captured["calls"] == 1
    user_payload = json.loads(captured["payload"]["input"])
    assert user_payload["question"] == request_payload()["question"]
    assert user_payload["minimumLength"] == 72
    assert user_payload["targetLength"] == 76
    assert "example.com" not in json.dumps(captured["payload"])
    assert result.character_count == len(result.answer)
    assert result.minimum_length == 72
    assert result.target_length == 76
    assert result.evidence[0].title == "배포 자동화"


def test_short_answer_is_expanded_once_with_shared_length_contract():
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        answer = "가" * 600 if len(requests) == 1 else "나" * 950
        return httpx.Response(200, json=response_payload(answer))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))
    result = asyncio.run(client.generate(request))

    assert len(requests) == 2
    first_payload = json.loads(requests[0].content)
    correction_payload = json.loads(requests[1].content)
    first_input = json.loads(first_payload["input"])
    correction_input = json.loads(correction_payload["input"])
    assert first_input["mode"] == "draft"
    assert correction_input["mode"] == "draft"
    assert correction_input["currentAnswer"] == "가" * 600
    assert correction_input["correction"]["reasons"] == ["length_below"]
    assert correction_input["correction"]["requiredMinimumLength"] == 900
    assert correction_input["correction"]["desiredTargetLength"] == 950
    assert correction_input["correction"]["maximumLength"] == 1_000
    assert correction_input["minimumLength"] == 900
    assert correction_input["targetLength"] == 950
    assert correction_input["experiences"] == first_input["experiences"]
    assert "전체 답변을 처음부터" in correction_payload["instructions"]
    assert requests[1].extensions["timeout"]["read"] <= requests[0].extensions["timeout"]["read"]
    assert result.answer == "나" * 950
    assert result.character_count == 950
    assert result.corrected is True


def test_verified_job_posting_and_experience_are_reported_without_extra_call():
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(
            200,
            json=response_payload(
                "가" * 950,
                matched_requirement_ids=["posting-description", "unknown-requirement"],
            ),
        )

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000, jobPosting=job_posting()))
    result = asyncio.run(client.generate(request))

    assert len(requests) == 1
    provider_request = json.loads(requests[0].content)
    provider_input = json.loads(provider_request["input"])
    assert provider_input["jobPosting"]["postingId"] == "posting-1"
    assert provider_input["jobPosting"]["description"] == job_posting()["description"]
    assert "인터넷이나 사전 지식으로 회사를 조사" in provider_request["instructions"]
    assert result.used_experience_ids == ["experience-1"]
    assert result.matched_job_requirement_ids == ["posting-description"]
    assert result.corrected is False


def test_missing_job_and_experience_connection_are_corrected_once():
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        if len(requests) == 1:
            return httpx.Response(200, json=response_payload("가" * 950, evidence_id="unknown"))
        return httpx.Response(
            200,
            json=response_payload("나" * 950, matched_requirement_ids=["posting-description"]),
        )

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000, jobPosting=job_posting()))
    result = asyncio.run(client.generate(request))

    assert len(requests) == 2
    correction = json.loads(json.loads(requests[1].content)["input"])
    assert correction["correction"]["reasons"] == [
        "job_requirement_missing",
        "experience_connection_missing",
    ]
    assert correction["currentAnswer"] == "가" * 950
    assert result.answer == "나" * 950
    assert result.corrected is True


def test_job_connection_failure_after_one_correction_is_not_success(caplog):
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=response_payload("가" * 950, evidence_id="unknown"))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000, jobPosting=job_posting()))

    with caplog.at_level(logging.WARNING), pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(client.generate(request, request_id="synthetic-request"))
    assert error.value.code == "COVER_LETTER_AI_JOB_CONTEXT_NOT_MET"
    assert calls == 2
    assert "stage=job_context_not_met" in caplog.text
    assert "attempts=2" in caplog.text
    assert job_posting()["description"] not in caplog.text


def test_revise_prompt_preserves_answer_and_uses_job_specific_instructions():
    captured = {}

    async def handler(request: httpx.Request):
        captured["payload"] = json.loads(request.content)
        return httpx.Response(200, json=response_payload("가" * 76))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(mode="revise", currentAnswer="기존 답변"))
    asyncio.run(client.generate(request))

    developer = captured["payload"]["instructions"]
    assert "currentAnswer의 사실과 의도를 유지" in developer
    assert "가장 잘 맞는 실제 업무·자격 한두 개" in developer
    assert "공고의 모든 항목을 나열하지 않으며" in developer
    assert "입사 후 기여 방향으로 마무리" not in developer


def test_draft_prompt_selects_best_matching_requirements_and_experience():
    captured = {}

    async def handler(request: httpx.Request):
        captured["payload"] = json.loads(request.content)
        return httpx.Response(200, json=response_payload("가" * 76))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(jobPosting=job_posting()))
    asyncio.run(client.generate(request))

    developer = captured["payload"]["instructions"]
    # 공고 항목을 전부 나열하면 근거가 얕아지고 분량이 넘치므로 가장 잘 맞는 항목과 경험만 고르게 한다.
    assert "뒷받침할 수 있는 항목을 한두 개만 골라 깊게 연결한다" in developer
    assert "가장 잘 맞는 하나를 중심으로 역할·행동·결과" in developer
    assert "다루지 않은 항목의 ID는 적지 않는다" in developer
    assert "currentAnswer의 사실과 의도를 유지" not in developer


def test_length_correction_is_attempted_at_most_once():
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=response_payload("가" * 600))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))

    result = asyncio.run(client.generate(request))
    assert result.character_count == 600
    assert result.corrected is True
    assert calls == 2


@pytest.mark.parametrize("mode", ["draft", "revise"])
def test_over_limit_answer_is_rewritten_as_a_complete_answer_for_both_modes(mode):
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        answer = "가" * 1_034 if len(requests) == 1 else "나" * 980
        return httpx.Response(200, json=response_payload(answer))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(
        request_payload(maxLength=1_000, mode=mode, currentAnswer="기존 답변" if mode == "revise" else "")
    )
    result = asyncio.run(client.generate(request))

    provider_payload = json.loads(requests[1].content)
    correction = json.loads(provider_payload["input"])
    assert correction["correction"]["reasons"] == ["length_above"]
    assert correction["correction"]["currentCharacterCount"] == 1_034
    assert correction["mode"] == mode
    assert "뒤 문단을 버리지 말고" in provider_payload["instructions"]
    assert "모든 문장과 구성 항목을 완결" in provider_payload["instructions"]
    assert result.answer == "나" * 980
    assert result.safety_trimmed is False
    assert result.corrected is True


def test_over_limit_answer_is_rewritten_even_when_information_is_missing():
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        if len(requests) == 1:
            return httpx.Response(
                200,
                json=response_payload(
                    "가" * 1_034,
                    missing_information=["구체적인 성과를 확인해 주세요."],
                ),
            )
        return httpx.Response(
            200,
            json=response_payload(
                "나" * 980,
                missing_information=["구체적인 성과를 확인해 주세요."],
            ),
        )

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))
    result = asyncio.run(client.generate(request))

    correction = json.loads(json.loads(requests[1].content)["input"])
    assert correction["correction"]["reasons"] == ["length_above"]
    assert result.answer == "나" * 980
    assert result.missing_information == ["구체적인 성과를 확인해 주세요."]
    assert len(requests) == 2


def test_overcompressed_answer_is_balanced_with_retained_core_once():
    requests = []
    answers = ["가" * 1_034, "나" * 600, "다" * 950]

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json=response_payload(answers[len(requests) - 1]))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))
    result = asyncio.run(client.generate(request))

    balance_payload = json.loads(requests[2].content)
    balance = json.loads(balance_payload["input"])
    assert balance["currentAnswer"] == "나" * 600
    assert balance["correction"]["reasons"] == ["length_below_after_compression"]
    assert "삭제한 비핵심 내용이나 일반론은 되살리지 않는다" in balance_payload["instructions"]
    assert result.answer == "다" * 950
    assert result.character_count == 950
    assert result.corrected is True
    assert len(requests) == 3


def test_balance_that_shortens_answer_keeps_the_closer_complete_compression():
    requests = []
    answers = ["가" * 1_034, "나" * 800, "다" * 700]

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json=response_payload(answers[len(requests) - 1]))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))
    result = asyncio.run(client.generate(request))

    assert result.answer == "나" * 800
    assert result.character_count == 800
    assert result.minimum_length == 900
    assert result.corrected is True
    assert result.safety_trimmed is False
    assert len(requests) == 3


def test_answer_still_over_limit_after_rewrite_is_rejected_instead_of_trimmed(caplog):
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json=response_payload("가" * 1_034))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))

    with caplog.at_level(logging.WARNING), pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(client.generate(request, request_id="synthetic-request"))

    balance = json.loads(json.loads(requests[2].content)["input"])
    assert balance["correction"]["reasons"] == ["length_above_after_compression"]
    assert error.value.code == "COVER_LETTER_AI_LENGTH_TARGET_NOT_MET"
    assert len(requests) == 3
    assert "stage=length_target_not_met" in caplog.text
    assert "character_count=1034" in caplog.text


def test_missing_information_short_answer_is_not_expanded():
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json=response_payload("가" * 600, missing_information=["구체적인 성과를 확인해 주세요."]),
        )

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))

    result = asyncio.run(client.generate(request))
    assert result.character_count == 600
    assert result.corrected is False
    assert result.missing_information == ["구체적인 성과를 확인해 주세요."]
    assert calls == 1


@pytest.mark.parametrize(
    ("answer_length", "expected_length"),
    [
        (899, 899),
        (900, 900),
        (950, 950),
        (1_000, 1_000),
    ],
)
def test_displayed_limit_returns_short_answer_but_never_exceeds_maximum(answer_length, expected_length):
    async def handler(_request: httpx.Request):
        return httpx.Response(200, json=response_payload("가" * answer_length))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000))

    result = asyncio.run(client.generate(request))
    assert result.character_count == expected_length
    assert result.minimum_length == 900
    assert result.target_length == 950
    assert result.max_length == 1_000


def test_known_experience_ids_are_enforced_without_mutating_answer():
    async def handler(_request: httpx.Request):
        answer = "첫 문장입니다. " + "가" * 60
        return httpx.Response(200, json=response_payload(answer, evidence_id="unknown-experience"))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=80))
    result = asyncio.run(client.generate(request))

    assert result.answer == "첫 문장입니다. " + "가" * 60
    assert result.safety_trimmed is False
    assert result.evidence == []


def test_unstated_limit_still_has_a_server_side_safety_ceiling():
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        answer = "가" * 1_200 if calls == 1 else "나" * 980
        return httpx.Response(200, json=response_payload(answer))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=0))
    result = asyncio.run(client.generate(request))

    assert result.max_length == 0
    assert result.minimum_length == 0
    assert result.target_length == 0
    assert len(result.answer) == 980
    assert result.safety_trimmed is False
    assert result.corrected is True
    assert calls == 2


def test_output_limit_uses_the_same_utf16_units_as_browser_maxlength():
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=response_payload("😀가" if calls == 1 else "😀"))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=2))
    result = asyncio.run(client.generate(request))

    assert result.answer == "😀"
    assert result.character_count == 2
    assert result.safety_trimmed is False
    assert calls == 2


def test_provider_rate_limit_is_not_retried_or_hidden():
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(429, json={"error": {"message": "synthetic"}})

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    with pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(client.generate(CoverLetterGenerationRequest.model_validate(request_payload())))
    assert error.value.status == 429
    assert error.value.code == "COVER_LETTER_AI_RATE_LIMITED"
    assert calls == 1


def test_incomplete_response_retries_once_with_larger_budget(caplog):
    requests = []
    truncated = response_payload("미완성", finish_reason="length")
    truncated["usage"] = {
        "output_tokens": 2_000,
        "output_tokens_details": {"reasoning_tokens": 2_000},
    }
    responses = [truncated, response_payload("가" * 76)]

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json=responses.pop(0))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    with caplog.at_level(logging.WARNING):
        result = asyncio.run(
            client.generate(
                CoverLetterGenerationRequest.model_validate(request_payload()),
                request_id="00000000-0000-4000-8000-000000000001",
            )
        )

    budgets = [json.loads(request.content)["max_output_tokens"] for request in requests]
    assert budgets == [2_000, 4_000]
    assert result.answer == "가" * 76
    assert "primary_completion_tokens=2000" in caplog.text
    assert "recovery_completion_tokens=4000" in caplog.text
    assert "reasoning_tokens=2000" in caplog.text
    assert "미완성" not in caplog.text


def test_incomplete_response_reports_truncation_after_one_recovery_without_logging_content(caplog):
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json=response_payload("미완성", finish_reason="length"))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    with caplog.at_level(logging.WARNING), pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(
            client.generate(
                CoverLetterGenerationRequest.model_validate(request_payload()),
                request_id="00000000-0000-4000-8000-000000000001",
            )
        )
    assert error.value.status == 502
    assert error.value.code == "COVER_LETTER_AI_OUTPUT_TRUNCATED"
    assert [json.loads(request.content)["max_output_tokens"] for request in requests] == [2_000, 4_000]
    assert "request_id=00000000-0000-4000-8000-000000000001" in caplog.text
    assert "finish_reason=max_output_tokens" in caplog.text
    assert "미완성" not in caplog.text


def test_recovery_budget_is_reused_by_followup_content_correction():
    requests = []
    responses = [
        response_payload("미완성", finish_reason="length"),
        response_payload("가" * 60),
        response_payload("나" * 76),
    ]

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(200, json=responses.pop(0))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    result = asyncio.run(client.generate(CoverLetterGenerationRequest.model_validate(request_payload())))

    assert [json.loads(request.content)["max_output_tokens"] for request in requests] == [
        2_000,
        4_000,
        4_000,
    ]
    assert result.answer == "나" * 76
    assert result.corrected is True


def test_truncation_at_maximum_budget_is_not_retried():
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=response_payload("미완성", finish_reason="length"))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=10_000))
    with pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(client.generate(request))

    assert error.value.code == "COVER_LETTER_AI_OUTPUT_TRUNCATED"
    assert calls == 1


def test_content_filter_and_refusal_are_reported_separately():
    responses = [
        response_payload("중단", finish_reason="content_filter"),
        response_payload("거부"),
    ]
    responses[1]["output"][0]["content"] = [{"type": "refusal", "refusal": "synthetic refusal"}]

    async def handler(_request: httpx.Request):
        return httpx.Response(200, json=responses.pop(0))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    for _ in range(2):
        with pytest.raises(CoverLetterGenerationError) as error:
            asyncio.run(client.generate(CoverLetterGenerationRequest.model_validate(request_payload())))
        assert error.value.code == "COVER_LETTER_AI_CONTENT_FILTERED"


def test_schema_mismatch_and_provider_rejection_have_distinct_codes():
    invalid = response_payload("합성 답변")
    invalid["output"][0]["content"][0]["text"] = json.dumps(
        {"answer": "합성 답변", "reasons": [], "evidence": [], "missingInformation": []}
    )
    responses = [
        httpx.Response(200, json=invalid),
        httpx.Response(400, json={"error": {"message": "synthetic"}}),
    ]

    async def handler(_request: httpx.Request):
        return responses.pop(0)

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    expected = ["COVER_LETTER_AI_SCHEMA_MISMATCH", "COVER_LETTER_AI_PROVIDER_REJECTED"]
    for code in expected:
        with pytest.raises(CoverLetterGenerationError) as error:
            asyncio.run(client.generate(CoverLetterGenerationRequest.model_validate(request_payload())))
        assert error.value.code == code


def test_unexpected_provider_error_reports_stage_without_logging_message(caplog):
    async def handler(_request: httpx.Request):
        raise TypeError("private-secret")

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    with caplog.at_level(logging.WARNING), pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(
            client.generate(
                CoverLetterGenerationRequest.model_validate(request_payload()),
                request_id="00000000-0000-4000-8000-000000000001",
            )
        )
    assert error.value.code == "COVER_LETTER_AI_INTERNAL_ERROR"
    assert "stage=provider_request" in caplog.text
    assert "exception_class=TypeError" in caplog.text
    assert "private-secret" not in caplog.text


def test_output_transform_error_reports_stage_without_logging_message(monkeypatch, caplog):
    async def handler(_request: httpx.Request):
        return httpx.Response(200, json=response_payload("합성 답변"))

    def fail_utf16(_value: str):
        raise ValueError("private-secret")

    monkeypatch.setattr(cover_letter, "_utf16_length", fail_utf16)
    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    with caplog.at_level(logging.WARNING), pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(
            client.generate(
                CoverLetterGenerationRequest.model_validate(request_payload()),
                request_id="00000000-0000-4000-8000-000000000001",
            )
        )
    assert error.value.code == "COVER_LETTER_AI_INTERNAL_ERROR"
    assert "stage=output_transform" in caplog.text
    assert "exception_class=ValueError" in caplog.text
    assert "private-secret" not in caplog.text


def test_gms_key_cannot_be_sent_to_a_non_gms_endpoint():
    invalid_endpoints = [
        "https://api.openai.com/v1",
        "http://gms.ssafy.io/v1",
        "https://gms.ssafy.io/v1",
        "https://gms.ssafy.io:invalid/v1",
        "https://gms.ssafy.io@invalid.example/v1",
    ]
    for endpoint in invalid_endpoints:
        with pytest.raises(CoverLetterGenerationError) as error:
            GmsCoverLetterClient("synthetic", base_url=endpoint)
        assert error.value.status == 503
        assert error.value.code == "COVER_LETTER_AI_NOT_CONFIGURED"


def test_internal_route_requires_server_token_and_rejects_browser_origin(monkeypatch):
    token = "synthetic-cover-letter-token-123456789"
    monkeypatch.setenv("COVER_LETTER_AI_INTERNAL_TOKEN", token)
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    path = "/internal/cover-letter/generate"

    assert client.post(path, json=request_payload()).status_code == 401
    headers = {"Authorization": "Bearer " + token}
    assert (
        client.post(
            path,
            headers={**headers, "Origin": "https://example.test"},
            json=request_payload(),
        ).status_code
        == 401
    )


def test_internal_route_logs_safe_request_schema_details(monkeypatch, caplog):
    token = "synthetic-cover-letter-token-123456789"
    monkeypatch.setenv("COVER_LETTER_AI_INTERNAL_TOKEN", token)
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    with caplog.at_level(logging.WARNING):
        response = client.post(
            "/internal/cover-letter/generate",
            headers={"Authorization": "Bearer " + token},
            json=request_payload(question="private-secret", maxLength=-1),
        )

    assert response.status_code == 422
    assert response.json()["detail"] == "COVER_LETTER_AI_INVALID_REQUEST"
    assert "stage=request_schema" in caplog.text
    assert '"location":"maxLength"' in caplog.text
    assert '"type":"greater_than_equal"' in caplog.text
    assert "private-secret" not in caplog.text


def test_internal_route_logs_json_error_class_without_request_body(monkeypatch, caplog):
    token = "synthetic-cover-letter-token-123456789"
    monkeypatch.setenv("COVER_LETTER_AI_INTERNAL_TOKEN", token)
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    with caplog.at_level(logging.WARNING):
        response = client.post(
            "/internal/cover-letter/generate",
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
            content=b'{"question":"private-secret"',
        )

    assert response.status_code == 422
    assert response.json()["detail"] == "COVER_LETTER_AI_INVALID_REQUEST"
    assert "stage=request_json" in caplog.text
    assert "exception_class=JSONDecodeError" in caplog.text
    assert "private-secret" not in caplog.text


def test_internal_route_does_not_misclassify_unhandled_generation_error(monkeypatch, caplog):
    token = "synthetic-cover-letter-token-123456789"
    monkeypatch.setenv("COVER_LETTER_AI_INTERNAL_TOKEN", token)

    class FailingClient:
        async def generate(self, _payload, *, request_id):
            raise RuntimeError(f"private-secret-{request_id}")

    monkeypatch.setattr(GmsCoverLetterClient, "from_environment", lambda: FailingClient())
    app = FastAPI()
    app.include_router(router)

    with caplog.at_level(logging.WARNING):
        response = TestClient(app).post(
            "/internal/cover-letter/generate",
            headers={"Authorization": "Bearer " + token},
            json=request_payload(),
        )

    assert response.status_code == 502
    assert response.json()["detail"] == "COVER_LETTER_AI_INTERNAL_ERROR"
    assert "stage=generation_unhandled" in caplog.text
    assert "exception_class=RuntimeError" in caplog.text
    assert "private-secret" not in caplog.text


def test_missing_gms_key_is_reported_without_accepting_openai_key(monkeypatch):
    token = "synthetic-cover-letter-token-123456789"
    monkeypatch.setenv("COVER_LETTER_AI_INTERNAL_TOKEN", token)
    monkeypatch.delenv("GMS_API_KEY", raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "must-not-be-used")
    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).post(
        "/internal/cover-letter/generate",
        headers={"Authorization": "Bearer " + token},
        json=request_payload(),
    )
    assert response.status_code == 503
    assert response.json()["detail"] == "COVER_LETTER_AI_NOT_CONFIGURED"


def test_description_only_posting_does_not_fail_on_missing_requirement_marker():
    """요건 목록 없이 본문만 있는 공고에서 모델이 요건 표식을 끝내 빠뜨려도, 경험을 이은 답변은 돌려준다."""
    calls = 0

    async def handler(_request: httpx.Request):
        nonlocal calls
        calls += 1
        return httpx.Response(200, json=response_payload("가" * 950))

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000, jobPosting=job_posting()))

    result = asyncio.run(client.generate(request))
    assert calls == 2  # 요건 연결을 한 번 보정해 본 뒤에도 표식이 없으면 본문 하나를 근거로 본다
    assert result.matched_job_requirement_ids == ["posting-description"]
    assert result.used_experience_ids == ["experience-1"]


def test_reported_missing_information_returns_draft_instead_of_context_failure():
    """모델이 저장 경험에 필요한 정보가 없다고 밝히면 실패로 버리지 않고, 초안과 부족한 정보를 함께 돌려준다."""
    requests = []

    async def handler(request: httpx.Request):
        requests.append(request)
        return httpx.Response(
            200,
            json=response_payload(
                "가" * 600,
                evidence_id="unknown",
                missing_information=["지원 직무와 이어지는 경험이 저장돼 있지 않습니다."],
            ),
        )

    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000, jobPosting=job_posting()))

    result = asyncio.run(client.generate(request))
    # 공고 요건 연결만 한 번 보정한다. 경험 연결·분량은 지어낼 위험이 있어 보정하지 않는다.
    assert len(requests) == 2
    correction = json.loads(json.loads(requests[1].content)["input"])
    assert correction["correction"]["reasons"] == ["job_requirement_missing"]
    assert result.used_experience_ids == []
    assert result.missing_information == ["지원 직무와 이어지는 경험이 저장돼 있지 않습니다."]


def test_listed_requirements_still_fail_when_none_is_matched():
    """요건 목록이 있는 공고에서는 어떤 요건과도 잇지 못한 답변을 계속 실패로 둔다."""

    async def handler(_request: httpx.Request):
        return httpx.Response(200, json=response_payload("가" * 950))

    posting = job_posting() | {"qualifications": ["Python 개발 경험"]}
    client = GmsCoverLetterClient("synthetic", transport=httpx.MockTransport(handler))
    request = CoverLetterGenerationRequest.model_validate(request_payload(maxLength=1_000, jobPosting=posting))

    with pytest.raises(CoverLetterGenerationError) as error:
        asyncio.run(client.generate(request))
    assert error.value.code == "COVER_LETTER_AI_JOB_CONTEXT_NOT_MET"
