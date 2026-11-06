"""서버 설정으로만 행동·자료 모델을 분리한다. 실제 추론은 하지 않는다."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import material_match_router, material_set_router, web_action_router
from app.ai import web_action_service as service

KEYS = ("WEB_ACTION_MODEL_ENDPOINT", "WEB_ACTION_MODEL", "WEB_ACTION_MODEL_REF")
OVERRIDE = ("http://127.0.0.1:8894/v1", "action-only", "action-checkpoint")


@pytest.fixture
def configured(monkeypatch):
    for key in KEYS:
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "v3")
    monkeypatch.setenv("MATERIAL_MATCH_ENDPOINT", "http://127.0.0.1:8893/v1")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL", "material-only")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL_REF", "material-checkpoint")
    return service.Backend("http://127.0.0.1:8893/v1", "material-only", "material-checkpoint")


@pytest.mark.parametrize("blank", [False, True])
def test_unset_and_example_blank_override_preserve_single_backend(configured, monkeypatch, blank):
    if blank:
        for key in KEYS: monkeypatch.setenv(key, "")
    assert service.configured_backend() == configured
    assert service.configured_material_backend() == configured


def test_complete_override_binds_only_action_model_format(configured, monkeypatch):
    for key, value in zip(KEYS, OVERRIDE): monkeypatch.setenv(key, value)
    checked = []
    monkeypatch.setattr(service, "configured_format", lambda ref: checked.append(ref))
    assert service.configured_backend() == service.Backend(*OVERRIDE)
    assert service.configured_material_backend() == configured
    assert checked == ["action-checkpoint"]


@pytest.mark.parametrize("indices", [(0,), (1,), (2,), (0, 1), (0, 2), (1, 2)])
def test_partial_override_fails_without_falling_back(configured, monkeypatch, indices):
    for index in indices: monkeypatch.setenv(KEYS[index], OVERRIDE[index])
    with pytest.raises(ValueError, match="MODEL_NOT_CONFIGURED"):
        service.configured_backend()
    assert service.configured_material_backend() == configured


@pytest.mark.parametrize("endpoint", ["http://remote.example/v1", "https://127.0.0.1/v1",
    "http://user:secret@127.0.0.1/v1", "http://127.0.0.1/v1?model=other", "http://127.0.0.1/other"])
def test_action_override_preserves_loopback_endpoint_restrictions(configured, monkeypatch, endpoint):
    for key, value in zip(KEYS, OVERRIDE): monkeypatch.setenv(key, value)
    monkeypatch.setenv(KEYS[0], endpoint)
    with pytest.raises(ValueError, match="LOCAL_MODEL_ENDPOINT_REQUIRED"):
        service.configured_backend()


@pytest.mark.parametrize("key", KEYS[1:])
def test_model_and_ref_validation_remains_required(configured, monkeypatch, key):
    for item, value in zip(KEYS, OVERRIDE): monkeypatch.setenv(item, value)
    monkeypatch.setenv(key, "invalid private value")
    with pytest.raises(ValueError, match="MODEL_NOT_CONFIGURED"):
        service.configured_backend()


def test_material_single_and_set_routes_keep_old_model_with_action_v4_override(configured, monkeypatch):
    for key, value in zip(KEYS, OVERRIDE): monkeypatch.setenv(key, value)
    # 행동 서식 증거가 없어 행동 호출이 차단되어도 자료 선택 설정은 영향을 받지 않는다.
    monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "v4")
    monkeypatch.delenv("WEB_ACTION_FORMAT_MANIFEST", raising=False)
    token = "synthetic-service-token-" + "a" * 32
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", token)
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "true")
    monkeypatch.setenv("MATERIAL_MATCH_POLICY", "single")
    monkeypatch.setenv("WEB_ACTION_ENABLED", "true")
    seen = []

    async def single(client, endpoint, model, item, requests):
        seen.append((endpoint, model)); requests.count += 1
        return "r0"

    async def files(client, backend, batch):
        seen.append((backend.endpoint, backend.model))
        return ["r0"]

    monkeypatch.setattr(material_match_router, "select", single)
    monkeypatch.setattr(material_set_router, "propose", files)
    app = FastAPI()
    for router in (material_match_router.router, material_set_router.router, web_action_router.router): app.include_router(router)
    client = TestClient(app); headers = {"Authorization": "Bearer " + token}
    field = {"kind": "file", "label": "증명서", "required": True, "max_length": None, "accept": ".pdf"}
    candidates = [{"material_ref": "r0", "kind": "file", "label": "승인 증명서", "question": None,
                   "application": "selected", "boolean": None, "characters": None, "utf16_units": None,
                   "media_type": "application/pdf", "purpose": "CERTIFICATE"}]
    one = client.post("/internal/material-match/suggest", headers=headers, json={"contract_version": "material-match.v1",
        "items": [{"field_ref": "q0", "field": field, "candidates": candidates}]})
    many = client.post("/internal/material-set-match/suggest", headers=headers, json={"contract_version": "material-set-match.v1",
        "field": {**field, "multiple": True}, "candidates": candidates})
    assert one.status_code == many.status_code == 200
    assert one.json()["model_ref"] == many.json()["model_ref"] == configured.model_ref
    assert seen == [(configured.endpoint, configured.model)] * 2
    action = client.post("/internal/web-action/suggest", headers={**headers, "X-Jobis-Page-Origin": "https://example.test"}, json={})
    assert action.status_code == 503 and action.headers["X-Web-Action-Model-Requests"] == "0"


def test_request_cannot_select_action_backend(configured, monkeypatch):
    for key, value in zip(KEYS, OVERRIDE): monkeypatch.setenv(key, value)
    token = "synthetic-service-token-" + "b" * 32
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", token); monkeypatch.setenv("WEB_ACTION_ENABLED", "true")
    seen = []

    async def proposal(client, backend, observation):
        seen.append(backend)
        return {"action": "needs_user_input", "element_ref": None}

    monkeypatch.setattr(web_action_router, "propose", proposal)
    app = FastAPI(); app.include_router(web_action_router.router); client = TestClient(app)
    body = {"goal": "승인 자료 입력", "history": [], "elements": [{"ref": "e0", "tag": "input", "role": "textbox", "name": "이름"}]}
    headers = {"Authorization": "Bearer " + token, "X-Jobis-Page-Origin": "https://example.test"}
    for key in ("model", "model_ref", "endpoint"):
        response = client.post("/internal/web-action/suggest", headers=headers, json={**body, key: "other"})
        assert response.status_code == 422
    assert seen == []
    response = client.post("/internal/web-action/suggest", headers=headers, json=body)
    assert response.status_code == 200 and seen == [service.Backend(*OVERRIDE)]
    assert response.headers["X-Web-Action-Model-Ref"] == "action-checkpoint"
