import asyncio
import copy
import json

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import material_match_router as module


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", "synthetic-service-token-12345678901234567890")
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "true")
    monkeypatch.setenv("MATERIAL_MATCH_ENDPOINT", "http://127.0.0.1:8899/v1")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL", "synthetic-not-model")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL_REF", "synthetic-checkpoint")
    app = FastAPI(); app.include_router(module.router)
    return TestClient(app), {"Authorization": "Bearer synthetic-service-token-12345678901234567890"}, {
        "contract_version": "material-match.v1", "items": [{"field_ref": "q0",
            "field": {"kind": "textarea", "label": "문제 해결 경험", "required": True, "max_length": 100, "accept": ""},
            "candidates": [{"material_ref": "r0", "kind": "answer", "label": "어려운 문제를 해결한 경험",
                "question": "어려운 문제를 해결한 경험", "application": "selected", "boolean": None,
                "characters": 20, "utf16_units": 20, "media_type": None}]}]}


def post(setup, **kwargs):
    client, headers, body = setup
    return client.post("/internal/material-match/suggest", headers=headers, json=body, **kwargs)


def test_private_service_disabled_configuration_and_origin(setup, monkeypatch):
    client, headers, body = setup
    path = "/internal/material-match/suggest"
    assert client.post(path, json=body).status_code == 401
    assert client.post(path, headers={**headers, "Origin": "https://example.test"}, json=body).status_code == 401
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "false")
    assert post(setup).status_code == 503
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "true")
    monkeypatch.setenv("MATERIAL_MATCH_ENDPOINT", "http://other.example/v1")
    assert post(setup).status_code == 503


def test_original_text_paths_credentials_and_duplicate_refs_are_rejected(setup):
    client, headers, original = setup
    for key in ("text", "file_bytes", "path", "cookie", "ownerId"):
        body = copy.deepcopy(original); body["items"][0]["candidates"][0][key] = "private-marker"
        result = client.post("/internal/material-match/suggest", headers=headers, json=body)
        assert result.status_code == 422 and "private-marker" not in result.text
    body = copy.deepcopy(original); body["items"][0]["candidates"] *= 2
    assert client.post("/internal/material-match/suggest", headers=headers, json=body).status_code == 422
    assert client.post("/internal/material-match/suggest", headers=headers, content=b"x"*300001).status_code == 413


def test_stub_selection_and_abstention_are_not_execution_authority(setup, monkeypatch):
    calls = []

    async def choose(_client, _endpoint, _model, item):
        calls.append(item.model_dump()); return "r0"
    monkeypatch.setattr(module, "select", choose)
    result = post(setup)
    assert result.status_code == 200 and result.headers["cache-control"] == "no-store"
    assert result.json()["suggestions"] == [{"field_ref": "q0", "material_ref": "r0"}]
    assert "text" not in calls[0]["candidates"][0]

    async def abstain(*_args): return None
    monkeypatch.setattr(module, "select", abstain)
    assert post(setup).json()["suggestions"][0]["material_ref"] is None


@pytest.mark.parametrize("choice", [
    {"finish_reason": "length", "message": {"content": '{"material_ref":"r0"}'}},
    {"finish_reason": "stop", "message": {"content": '{"material_ref":"r9"}'}},
    {"finish_reason": "stop", "message": {"content": '{"material_ref":"r0","action":"submit"}'}},
    {"finish_reason": "stop", "message": {"content": 'not json'}},
])
def test_actual_model_http_adapter_rejects_incomplete_and_unlisted_outputs(setup, choice):
    async def run():
        transport = httpx.MockTransport(lambda request: httpx.Response(200, json={"choices": [choice]}))
        async with httpx.AsyncClient(transport=transport) as client:
            with pytest.raises(ValueError):
                await module.select(client, "http://127.0.0.1:8899/v1", "synthetic", module.Item.model_validate(setup[2]["items"][0]))
    asyncio.run(run())


def test_actual_model_adapter_uses_fixed_prompt_enum_without_raw_answer(setup):
    async def run():
        def respond(request):
            body = json.loads(request.content)
            assert body["response_format"]["json_schema"]["schema"]["properties"]["material_ref"]["enum"] == ["__none__", "r0"]
            assert body["temperature"] == 0 and body["max_tokens"] == 128
            assert "어려운 문제" in body["messages"][1]["content"]
            return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": '{"material_ref":"r0"}'}}]})
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await module.select(client, "http://127.0.0.1:8899/v1", "synthetic", module.Item.model_validate(setup[2]["items"][0]))
    assert asyncio.run(run()) == "r0"


def test_model_errors_do_not_echo_private_input(setup, monkeypatch):
    async def failure(*_args): raise ValueError("private-marker")
    monkeypatch.setattr(module, "select", failure)
    result = post(setup)
    assert result.status_code == 503 and "private-marker" not in result.text
