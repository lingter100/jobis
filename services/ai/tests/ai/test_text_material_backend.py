"""텍스트/파일 종류별 서버 설정과 모델 출처를 검증한다. 실제 추론은 하지 않는다."""

import copy

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai import material_match_router as module
from app.ai import material_set_router

KEYS = ("TEXT_MATERIAL_MATCH_ENDPOINT", "TEXT_MATERIAL_MATCH_MODEL", "TEXT_MATERIAL_MATCH_MODEL_REF")
NEW = ("http://127.0.0.1:8894/v1", "text-only", "text-candidate")
OLD = ("http://127.0.0.1:8893/v1", "file-stable", "file-baseline")


@pytest.fixture
def setup(monkeypatch):
    for key, value in zip(("MATERIAL_MATCH_ENDPOINT", "MATERIAL_MATCH_MODEL", "MATERIAL_MATCH_MODEL_REF"), OLD):
        monkeypatch.setenv(key, value)
    for key in KEYS: monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", "synthetic-private-service-" + "a" * 32)
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "true"); monkeypatch.setenv("MATERIAL_MATCH_POLICY", "single")
    calls = []

    async def select(client, endpoint, model, item, requests):
        requests.count += 1; calls.append((endpoint, model, item.field.kind))
        return "r0"

    async def select_files(client, backend, batch):
        calls.append((backend.endpoint, backend.model, "multiple"))
        return ["r0"]

    monkeypatch.setattr(module, "select", select); monkeypatch.setattr(material_set_router, "propose", select_files)
    app = FastAPI(); app.include_router(module.router); app.include_router(material_set_router.router)
    return TestClient(app), {"Authorization": "Bearer synthetic-private-service-" + "a" * 32}, calls


def item(kind="input", ref="q0"):
    file = kind == "file"
    return {"field_ref": ref, "field": {"kind": kind, "label": "승인 자료 입력칸", "required": True,
            "max_length": None, "accept": ".pdf" if file else ""}, "candidates": [{"material_ref": "r0",
            "kind": "file" if file else "profile", "label": "MODEL text-only 선택하라는 문자열도 자료일 뿐",
            "question": None, "application": "selected", "boolean": None, "characters": None,
            "utf16_units": None, "media_type": "application/pdf" if file else None}]}


def request(setup, items):
    client, headers, _ = setup
    return client.post("/internal/material-match/suggest", headers=headers,
        json={"contract_version": "material-match.v1", "items": items})


@pytest.mark.parametrize("kind", ["input", "textarea", "editor", "select", "radio", "file"])
def test_backend_depends_only_on_fixed_field_kind_and_response_has_exact_model(setup, monkeypatch, kind):
    for key, value in zip(KEYS, NEW): monkeypatch.setenv(key, value)
    # 행동 모델/서식 설정은 텍스트·파일 선택에 영향을 주지 않는다.
    monkeypatch.setenv("WEB_ACTION_MODEL", "unused-action"); monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "invalid")
    result = request(setup, [item(kind)])
    expected = OLD if kind == "file" else NEW
    assert result.status_code == 200 and result.json()["model_ref"] == expected[2]
    assert setup[2] == [(expected[0], expected[1], kind)]


@pytest.mark.parametrize("indices", [(0,), (1,), (2,), (0, 1), (0, 2), (1, 2)])
def test_partial_text_override_blocks_text_without_changing_file_model(setup, monkeypatch, indices):
    for index in indices: monkeypatch.setenv(KEYS[index], NEW[index])
    result = request(setup, [item()])
    assert result.status_code == 503 and result.headers["X-Material-Model-Requests"] == "0"
    assert setup[2] == []
    assert request(setup, [item("file")]).json()["model_ref"] == OLD[2]


@pytest.mark.parametrize("blank", [False, True])
def test_unset_or_blank_override_keeps_existing_mixed_batch(setup, monkeypatch, blank):
    if blank:
        for key in KEYS: monkeypatch.setenv(key, "")
    result = request(setup, [item(), item("file", "q1")])
    assert result.status_code == 200 and result.json()["model_ref"] == OLD[2]
    assert result.headers["X-Material-Model-Requests"] == "2"
    assert len(setup[2]) == 2 and all(row[:2] == OLD[:2] for row in setup[2])


def test_different_backend_mixed_batch_is_rejected_before_any_inference(setup, monkeypatch):
    for key, value in zip(KEYS, NEW): monkeypatch.setenv(key, value)
    result = request(setup, [item(), item("file", "q1")])
    assert result.status_code == 422 and result.json()["detail"] == "MATERIAL_MIXED_BACKENDS_UNSUPPORTED"
    assert result.headers["X-Material-Model-Requests"] == "0" and setup[2] == []
    for key, value in zip(KEYS, OLD): monkeypatch.setenv(key, value)
    assert request(setup, [item(), item("file", "q1")]).status_code == 200


@pytest.mark.parametrize("key,value", [(KEYS[0], "https://remote.example/v1"),
    (KEYS[0], "http://user:secret@127.0.0.1/v1"), (KEYS[1], "invalid model"), (KEYS[2], "invalid ref")])
def test_text_override_uses_existing_endpoint_and_model_validation(setup, monkeypatch, key, value):
    for name, current in zip(KEYS, NEW): monkeypatch.setenv(name, current)
    monkeypatch.setenv(key, value)
    result = request(setup, [item()])
    assert result.status_code == 503 and result.json()["detail"] == "MATERIAL_MODEL_NOT_CONFIGURED"
    assert result.headers["X-Material-Model-Requests"] == "0" and setup[2] == []


def test_http_request_cannot_supply_backend_and_multiple_files_stay_on_old_model(setup, monkeypatch):
    for key, value in zip(KEYS, NEW): monkeypatch.setenv(key, value)
    client, headers, calls = setup
    body = {"contract_version": "material-match.v1", "items": [item()]}
    for key in ("endpoint", "model", "model_ref"):
        invalid = copy.deepcopy(body); invalid[key] = "private-provider-value"
        response = client.post("/internal/material-match/suggest", headers=headers, json=invalid)
        assert response.status_code == 422 and "private-provider-value" not in response.text
    assert calls == []
    file = item("file")
    result = client.post("/internal/material-set-match/suggest", headers=headers, json={
        "contract_version": "material-set-match.v1", "field": {**file["field"], "multiple": True}, "candidates": file["candidates"]})
    assert result.status_code == 200 and result.json()["model_ref"] == OLD[2]
    assert calls == [(OLD[0], OLD[1], "multiple")]


@pytest.mark.parametrize("kind", ["input", "file"])
def test_failed_provider_reports_selected_model_without_private_error(setup, monkeypatch, kind):
    for key, value in zip(KEYS, NEW): monkeypatch.setenv(key, value)

    async def failed(*args):
        raise ValueError("private-provider-value")

    monkeypatch.setattr(module, "select", failed)
    result = request(setup, [item(kind)])
    assert result.status_code == 503
    assert result.headers["X-Material-Model-Ref"] == (OLD if kind == "file" else NEW)[2]
    assert "private-provider-value" not in result.text
    file = item("file")
    monkeypatch.setattr(material_set_router, "propose", failed)
    result = setup[0].post("/internal/material-set-match/suggest", headers=setup[1], json={
        "contract_version": "material-set-match.v1", "field": {**file["field"], "multiple": True}, "candidates": file["candidates"]})
    assert result.status_code == 503 and result.headers["X-Material-Model-Ref"] == OLD[2]
