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
    monkeypatch.setenv("MATERIAL_MATCH_POLICY", "single")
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


@pytest.mark.parametrize("size,expected_calls", [(1, 1), (2, 2), (3, 3), (40, 3)])
def test_consensus_http_restores_original_material_identity_without_mutation(setup, size, expected_calls):
    item = copy.deepcopy(setup[2]["items"][0])
    template = item["candidates"][0]
    item["candidates"] = [{**template, "material_ref": f"r{39-i}", "label": f"자료 {i}"} for i in range(size)]
    original = copy.deepcopy(item)
    target = f"자료 {size-1}"
    observed = []

    async def run():
        def respond(request):
            body = json.loads(request.content)
            candidates = json.loads(body["messages"][1]["content"])["candidates"]
            assert [c["material_ref"] for c in candidates] == [f"r{i}" for i in range(size)]
            selected = next(c["material_ref"] for c in candidates if c["label"] == target)
            observed.append([c["label"] for c in candidates])
            return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {
                "content": json.dumps({"material_ref": selected})}}]})
        counter = module.ModelRequests()
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            result = await module.select_with_policy(client, "http://127.0.0.1:8899/v1", "test",
                module.Item.model_validate(item), "order_consensus", counter)
        assert counter.count == expected_calls
        return result

    assert asyncio.run(run()) == f"r{40-size}"
    assert len(observed) == expected_calls and item == original
    assert len({tuple(order) for order in observed}) == expected_calls


@pytest.mark.parametrize("results", [["r0", "r0", "r0"], ["r0", "r2", None], [None, None, None]])
def test_consensus_disagreement_or_abstention_never_uses_majority(setup, monkeypatch, results):
    monkeypatch.setenv("MATERIAL_MATCH_POLICY", "order_consensus")
    setup[2]["items"][0]["candidates"] = [
        {**setup[2]["items"][0]["candidates"][0], "material_ref": f"r{i}"} for i in range(3)]
    values = iter(results)
    async def choose(*_args): return next(values)
    monkeypatch.setattr(module, "select", choose)
    result = post(setup)
    assert result.status_code == 200
    assert result.json()["suggestions"][0]["material_ref"] is None
    assert result.headers["X-Material-Model-Requests"] == "3"
    assert result.headers["X-Material-Match-Policy"] == "order_consensus"


def test_consensus_mid_batch_error_discards_partial_proposals_and_reports_attempts(setup, monkeypatch):
    monkeypatch.setenv("MATERIAL_MATCH_POLICY", "order_consensus")
    setup[2]["items"].append({**copy.deepcopy(setup[2]["items"][0]), "field_ref": "q1"})
    async def choose(_client, _endpoint, _model, item):
        if item.field_ref == "q1": raise ValueError("private-marker")
        return "r0"
    monkeypatch.setattr(module, "select", choose)
    result = post(setup)
    assert result.status_code == 503 and "suggestions" not in result.json()
    assert "private-marker" not in result.text
    assert result.headers["X-Material-Model-Requests"] == "2"
    monkeypatch.setenv("MATERIAL_MATCH_POLICY", "typo")
    assert post(setup).json()["detail"] == "MATERIAL_MODEL_NOT_CONFIGURED"


def test_enabled_feature_defaults_to_consensus_without_changing_disabled_default(setup, monkeypatch):
    monkeypatch.delenv("MATERIAL_MATCH_POLICY")
    setup[2]["items"][0]["candidates"] = [
        {**setup[2]["items"][0]["candidates"][0], "material_ref": f"r{i}"} for i in range(3)]
    async def choose(*_args): return "r0"
    monkeypatch.setattr(module, "select", choose)
    result = post(setup)
    assert result.json()["suggestions"][0]["material_ref"] is None
    assert result.headers["X-Material-Model-Requests"] == "3"
    monkeypatch.delenv("MATERIAL_MATCH_ENABLED")
    assert post(setup).status_code == 503
