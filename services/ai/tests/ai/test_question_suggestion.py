"""범용 문항 경로의 CPU 계약 시험. 실제 4B 정확도와 구분한다."""
import asyncio
import copy
import json

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import question_suggestion_router as route
from app.ai.question_suggestion import (
    QuestionObservation,
    eligible_question,
    model_messages,
    output_schema,
    propose,
    targets,
    validate,
)
from app.ai.web_action_service import Backend, TokenBudgetExceeded

PATH = "/internal/question-selection/suggest"


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", "synthetic-question-token-12345678901234567890")
    monkeypatch.setenv("WEB_ACTION_ENABLED", "true")
    monkeypatch.setenv("MATERIAL_MATCH_ENDPOINT", "http://127.0.0.1:8899/v1")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL", "synthetic-not-model")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL_REF", "synthetic-checkpoint")
    app = FastAPI()
    app.include_router(route.router)
    headers = {"Authorization": "Bearer synthetic-question-token-12345678901234567890",
               "X-Jobis-Page-Origin": "https://careers.example.test"}
    body = {"schema_version": "generic-question-model-observation.v1", "history": [], "elements": [
        {"ref": "e0", "tag": "textarea", "role": "textbox", "name": "지원 동기를 작성해 주세요.", "max_length": 500},
        {"ref": "e1", "tag": "button", "role": "tab", "name": "자기소개서"},
        {"ref": "e2", "tag": "button", "role": "button", "name": "임시저장"}]}
    return TestClient(app), headers, body


def test_auth_origin_and_disabled_are_checked_without_model(setup, monkeypatch):
    client, headers, body = setup
    for extra in ({"Authorization": ""}, {"Origin": "https://example.test"}, {"Cookie": "PRIVATE_MARKER"}):
        assert client.post(PATH, headers={**headers, **extra}, json=body).status_code == 401
    assert client.post(PATH, headers={**headers, "X-Jobis-Page-Origin": "https://example.test/path"}, json=body).status_code == 422
    monkeypatch.delenv("WEB_ACTION_ENABLED")
    assert client.post(PATH, headers=headers, json=body).status_code == 503


@pytest.mark.parametrize("mutation", [
    lambda x: x.update(cookie="PRIVATE_MARKER"),
    lambda x: x["elements"][0].update(value="PRIVATE_MARKER"),
    lambda x: x["elements"][0].update(selected=["PRIVATE_MARKER"]),
    lambda x: x["elements"][0].update(checked=True),
    lambda x: x["elements"][0].update(type="password"),
    lambda x: x["elements"].append(copy.deepcopy(x["elements"][0])),
])
def test_secrets_selected_personal_conditions_and_duplicate_refs_rejected(setup, mutation):
    client, headers, body = setup
    mutation(body)
    response = client.post(PATH, headers=headers, json=body)
    assert response.status_code == 422 and "PRIVATE_MARKER" not in response.text


def test_reference_only_result_and_unsafe_action_fail_closed(setup, monkeypatch):
    client, headers, body = setup
    answer = {"question_refs": ["e0"], "next_action": {"action": "click", "element_ref": "e1"}}

    async def stub(*args):
        return answer

    monkeypatch.setattr(route, "propose", stub)
    result = client.post(PATH, headers=headers, json=body)
    assert result.status_code == 200
    assert result.json() == {**answer, "model_ref": "synthetic-checkpoint"}
    assert result.headers["cache-control"] == "no-store"
    answer["next_action"]["element_ref"] = "e2"
    assert client.post(PATH, headers=headers, json=body).status_code == 503
    answer["next_action"] = {"action": "done", "element_ref": None}
    answer["question_refs"] = ["e999"]
    assert client.post(PATH, headers=headers, json=body).status_code == 503


def test_apply_link_can_be_read_but_submit_save_apply_button_cannot(setup):
    body = setup[2]
    body["elements"] += [{"ref": "e3", "tag": "a", "role": "link", "name": "지원하기"},
                         {"ref": "e4", "tag": "button", "role": "button", "name": "지원하기"},
                         {"ref": "e5", "tag": "button", "role": "button", "name": "다음", "type": "submit"}]
    assert targets(body) == (["e0"], ["e1", "e3"])
    schema = output_schema(body)
    assert "uniqueItems" not in schema["properties"]["question_refs"]
    assert schema["properties"]["next_action"]["anyOf"][1]["properties"]["element_ref"]["enum"] == ["e1", "e3"]
    payload = json.loads(model_messages("synthetic-checkpoint", body)[-1]["content"])
    assert [candidate["ref"] for candidate in payload["read_navigation_candidates"]] == ["e1", "e3"]
    with pytest.raises(ValueError):
        validate({"question_refs": [], "next_action": {"action": "fill", "element_ref": "e0"}}, body)
    with pytest.raises(ValueError):
        validate({"question_refs": ["e0", "e0"], "next_action": {"action": "done", "element_ref": None}}, body)


@pytest.mark.parametrize("label,kind", [("이름 *", "text"), ("아이디", "text"), ("Full name:", "text"),
    ("학교명", "text"), ("회사명", "text"), ("기타 정보", "email"), ("응답", "date")])
def test_unambiguous_fact_fields_are_ineligible_even_with_textbox_role(setup, label, kind):
    body = setup[2]
    field = {"ref": "e0", "tag": "input", "role": "textbox", "name": label, "type": kind}
    body["elements"] = [field]
    assert targets(body)[0] == []
    assert output_schema(body)["properties"]["question_refs"]["maxItems"] == 0
    with pytest.raises(ValueError):
        validate({"question_refs": ["e0"], "next_action": {"action": "done", "element_ref": None}}, body)
    assert not eligible_question(field)


@pytest.mark.parametrize("label", ["학교에서 배운 것을 업무에 어떻게 적용했나요?", "전공을 선택한 이유를 설명하세요.",
    "회사명 대신 본인의 기여와 경험을 구체적으로 설명해 주세요.", "경력과 지원 동기를 작성해 주세요."])
def test_fact_words_within_narrative_prompts_remain_candidates(label):
    assert eligible_question({"ref": "e0", "tag": "textarea", "role": "textbox", "name": label})


def test_unidentified_textarea_is_not_guessed_but_remains_in_observation(setup):
    body = setup[2]
    body["elements"][0].update(name="  ", context="\n")
    assert targets(body)[0] == []
    assert "e0" in json.dumps(model_messages("synthetic-checkpoint", body), ensure_ascii=False)
    with pytest.raises(ValueError):
        validate({"question_refs": ["e0"], "next_action": {"action": "done", "element_ref": None}}, body)
    body["elements"][0]["context"] = "협업에서 문제를 해결한 경험을 설명하세요."
    assert targets(body)[0] == ["e0"]


def test_same_model_tokenizer_and_json_schema_transport_without_credentials(setup):
    body = setup[2]
    calls = []

    def respond(request):
        value = json.loads(request.content)
        calls.append((request.url.path, value))
        assert "authorization" not in request.headers and "x-jobis-page-origin" not in request.headers
        if request.url.path == "/tokenize":
            return httpx.Response(200, json={"count": 200, "max_model_len": 8192})
        assert request.url.path == "/v1/chat/completions"
        assert value["response_format"]["json_schema"]["schema"] == output_schema(body)
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
            "question_refs": ["e0"], "next_action": {"action": "done", "element_ref": None}})}}]})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await propose(client, Backend("http://127.0.0.1:8899/v1", "synthetic-not-model", "synthetic-checkpoint"), QuestionObservation.model_validate(body))

    assert asyncio.run(run())["question_refs"] == ["e0"]
    assert len(calls) == 2
    assert calls[0][1]["messages"] == calls[1][1]["messages"] == model_messages("synthetic-checkpoint", body)


def test_context_limit_is_not_silent_truncation_and_input_size_is_bounded(setup, monkeypatch):
    client, headers, body = setup

    async def fail(*args):
        raise TokenBudgetExceeded(9000, 8192)

    monkeypatch.setattr(route, "propose", fail)
    result = client.post(PATH, headers=headers, json=body)
    assert result.status_code == 422 and result.json()["detail"] == "QUESTION_MODEL_CONTEXT_EXCEEDED"
    assert client.post(PATH, headers=headers, content=b"x" * 524289).status_code == 413
