from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.ai.session_form_contract import safe_url
from app.ai.session_form_router import router
from tests.ai.session_form_fixtures import case


def test_server_only_http_prepares_private_current_form(monkeypatch):
    token = "synthetic-form-service-token-123456789"
    monkeypatch.setenv("FORM_OBSERVATION_TOKEN", token)
    app = FastAPI(); app.include_router(router)
    client = TestClient(app)
    path = "/internal/session-form/prepare"
    assert client.post(path, json={}).status_code == 401
    headers = {"Authorization": "Bearer " + token}
    assert client.post(path, headers={**headers, "Origin": "https://example.test"}, json={}).status_code == 401
    c, b = case(); now = datetime.now(UTC)
    c.pop("capture_sha256"); c["observed_at"] = now.isoformat()
    b.update(issued_at=(now-timedelta(seconds=1)).isoformat(), expires_at=(now+timedelta(seconds=120)).isoformat())
    payload = {"capture": c, "binding": b, "principalId": "user-a", "runnerJobRef": "synthetic-run"}
    response = client.post(path, headers=headers, json=payload)
    assert response.status_code == 200
    assert response.json()["request"]["snapshot"]["visibility"] == "private"
    assert response.json()["stored"] is False
    payload["principalId"] = "other-owner"
    assert client.post(path, headers=headers, json=payload).json()["status"] == "forbidden"
    assert client.post(path, headers=headers, content=b"x"*2_000_001).status_code == 413


def test_only_known_corporate_job_query_parameters():
    assert safe_url("https://careers.lg.com/apply/detail?id=123").endswith("id=123")
    for url in ["https://careers.lg.com/?token=secret", "https://careers.lg.com/?id=1&id=2", "https://evil.test/?id=1"]:
        with pytest.raises(ValueError):
            safe_url(url)
