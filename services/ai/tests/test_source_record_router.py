import asyncio
import copy
import json

import httpx
import pytest
from fastapi import FastAPI

from app.ai import source_record_router as module


def payload():
    return {"contract_version": "source-record-match.v1", "group": {
        "label": "경력", "descriptions": [], "instructions": ["경력을 입력하세요"],
        "instruction_coverage": {"complete": True, "reasons": []},
        "order_constraint": {"mode": "unknown", "evidenceLabels": []},
        "fields": [{"ref": "e0", "label": "회사명", "context": "경력", "tag": "input", "role": "textbox", "type": "text", "required": True, "options": []},
                   {"ref": "e1", "label": "고용형태", "context": "경력", "tag": "select", "role": "combobox", "type": None, "required": True, "options": ["정규직"]}]},
        "records": [{"record_ref": ref, "category": "경력", "title": "승인 경력",
                     "fields": [{"field_key": "company", "label": "회사명", "compatible_options": {"e1": []}},
                                {"field_key": "employmentType", "label": "고용형태", "compatible_options": {"e1": [0]}}]}
                    for ref in ("g0", "g1")]}


def test_record_protocol_preserves_all_candidates_and_rejects_raw_or_unknown_metadata():
    data = payload()
    assert module.validate_request(data) == ["g0", "g1"]
    assert module.validate_result({"compatible_refs": ["g0", "g1"], "uncertain_refs": [], "constraint_status": "none_confirmed"}, ["g0", "g1"])["compatible_refs"] == ["g0", "g1"]
    assert module.validate_result({"compatible_refs": [], "uncertain_refs": ["g0"], "constraint_status": "uncertain"}, ["g0", "g1"])["uncertain_refs"] == ["g0"]
    for bad in ({"compatible_refs": ["g0"], "uncertain_refs": ["g0"], "constraint_status": "specified"},
                {"compatible_refs": ["private-id"], "uncertain_refs": [], "constraint_status": "specified"}):
        with pytest.raises(ValueError):
            module.validate_result(bad, ["g0", "g1"])
    for mutate in (lambda d: d["records"][0].update(text="private original"),
                   lambda d: d["group"]["fields"][0].update(value="private original"),
                   lambda d: d["records"][0]["fields"][0]["compatible_options"].update(e1=[1])):
        bad = copy.deepcopy(data)
        mutate(bad)
        with pytest.raises(ValueError):
            module.validate_request(bad)


def test_internal_source_request_reuses_text_backend_and_checks_budget_before_generation(monkeypatch):
    for key, value in {"FORM_OBSERVATION_TOKEN": "t" * 40, "MATERIAL_MATCH_ENABLED": "true",
                       "MATERIAL_MATCH_ENDPOINT": "http://127.0.0.1:1/v1", "MATERIAL_MATCH_MODEL": "file-model", "MATERIAL_MATCH_MODEL_REF": "file-ref",
                       "TEXT_MATERIAL_MATCH_ENDPOINT": "http://127.0.0.1:2/v1", "TEXT_MATERIAL_MATCH_MODEL": "text-model", "TEXT_MATERIAL_MATCH_MODEL_REF": "text-ref"}.items():
        monkeypatch.setenv(key, value)
    actual_client = httpx.AsyncClient
    paths = []
    overflow = False

    def handler(request):
        paths.append(request.url.path)
        body = json.loads(request.content)
        assert body["model"] == "text-model"
        if request.url.path == "/tokenize":
            return httpx.Response(200, json={"count": 7900 if overflow else 500, "max_model_len": 8192})
        assert request.url.path == "/v1/chat/completions"
        assert body["max_tokens"] == 512
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(
            {"compatible_refs": ["g0", "g1"], "uncertain_refs": [], "constraint_status": "none_confirmed"})}}]})

    monkeypatch.setattr(module.httpx, "AsyncClient", lambda **kwargs: actual_client(transport=httpx.MockTransport(handler)))
    app = FastAPI()
    app.include_router(module.router)

    async def run():
        nonlocal overflow
        async with actual_client(transport=httpx.ASGITransport(app), base_url="http://test") as client:
            denied = await client.post("/internal/source-record/suggest", json=payload())
            assert denied.status_code == 401
            assert paths == []
            headers = {"Authorization": "Bearer " + "t" * 40}
            response = await client.post("/internal/source-record/suggest", json=payload(), headers=headers)
            assert response.status_code == 200
            assert response.json()["model_ref"] == "text-ref"
            assert response.json()["compatible_refs"] == ["g0", "g1"]
            assert paths == ["/tokenize", "/v1/chat/completions"]
            overflow = True
            response = await client.post("/internal/source-record/suggest", json=payload(), headers=headers)
            assert response.status_code == 422
            assert response.json()["detail"] == "MATERIAL_MODEL_CONTEXT_EXCEEDED"
            assert response.headers["X-Material-Model-Requests"] == "0"
            assert paths[-1] == "/tokenize"
    asyncio.run(run())
