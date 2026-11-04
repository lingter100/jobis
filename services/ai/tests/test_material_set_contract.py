import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.ai import material_set_router as module


def payload():
    return {"contract_version": "material-set-match.v1",
            "field": {"kind": "file", "label": "학력 증빙 전체", "multiple": True,
                      "required": True, "max_length": None, "accept": ".pdf"},
            "candidates": [{"material_ref": f"r{i}", "kind": "file", "label": label,
                            "question": None, "application": "selected", "boolean": None,
                            "characters": None, "utf16_units": None, "media_type": "application/pdf",
                            "purpose": purpose} for i, (label, purpose) in enumerate([
                                ("졸업 증명", "GRADUATION_CERTIFICATE"), ("성적 증명", "TRANSCRIPT"),
                                ("다른 종류", "CERTIFICATE")])]}


def test_complete_set_is_canonical_and_unconfirmed_set_is_not_guessed():
    batch = module.FileSet.model_validate(payload())
    assert module.validate_selection({"material_refs": ["r1", "r0"]}, batch) == ["r0", "r1"]
    assert module.validate_selection({"material_refs": None}, batch) is None
    for value in ([], ["r0", "r0"], ["r9"], [0]):
        with pytest.raises(ValueError):
            module.validate_selection({"material_refs": value}, batch)


def test_only_actual_multiple_file_fields_and_file_metadata_are_accepted():
    for key, value in (("multiple", False), ("kind", "textarea")):
        data = payload()
        data["field"][key] = value
        with pytest.raises(ValidationError):
            module.FileSet.model_validate(data)
    data = payload()
    data["candidates"][0]["kind"] = "answer"
    with pytest.raises(ValidationError):
        module.FileSet.model_validate(data)
    data = payload()
    data["candidates"][0]["path"] = "private-original-path"
    with pytest.raises(ValidationError):
        module.FileSet.model_validate(data)


def test_internal_route_uses_configured_model_and_preserves_authentication(monkeypatch):
    token = "synthetic-service-auth-" + "a" * 32
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", token)
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "true")
    monkeypatch.setenv("MATERIAL_MATCH_ENDPOINT", "http://127.0.0.1:1/v1")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL", "synthetic-model")
    monkeypatch.setenv("MATERIAL_MATCH_MODEL_REF", "synthetic-ref")
    calls = []

    async def fake(client, backend, batch):
        calls.append((backend.model, len(batch.candidates)))
        return ["r0", "r1"]

    monkeypatch.setattr(module, "propose", fake)
    app = FastAPI()
    app.include_router(module.router)
    client = TestClient(app)
    path = "/internal/material-set-match/suggest"
    assert client.post(path, json=payload()).status_code == 401
    headers = {"Authorization": "Bearer " + token}
    assert client.post(path, json=payload(), headers={**headers, "Origin": "https://example.test"}).status_code == 401
    response = client.post(path, json=payload(), headers=headers)
    assert response.json() == {"contract_version": "material-set-match.v1", "model_ref": "synthetic-ref",
                               "material_refs": ["r0", "r1"]}
    assert calls == [("synthetic-model", 3)]
    monkeypatch.setenv("MATERIAL_MATCH_ENABLED", "false")
    assert client.post(path, json=payload(), headers=headers).status_code == 503
