"""중앙 저장 결과의 읽기 전용 표 API와 원문·실패 상태 보존 검증."""

import copy
import json
import socket
import sqlite3

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import posting_format as formats
from tests.ai.test_posting_table import sample


def forbidden(*args, **kwargs):
    raise AssertionError("시험 중 추가 네트워크 호출이 발생했습니다.")


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    # 중앙 읽기 응답은 각 시험에서 지정한다. 모델·원문 재수집 통신은 허용하지 않는다.
    monkeypatch.setattr(socket, "create_connection", forbidden)
    monkeypatch.setattr(formats.central_analysis, "read", forbidden)


def database(tmp_path, job=None):
    job = copy.deepcopy(job or sample()[0])
    path = tmp_path / "jobs.db"
    with sqlite3.connect(path) as con:
        con.execute("CREATE TABLE postings(id INTEGER PRIMARY KEY,source TEXT,source_id TEXT,url TEXT,raw TEXT)")
        con.execute("CREATE TABLE posting_details(posting_id INTEGER PRIMARY KEY,html TEXT)")
        con.execute("INSERT INTO postings VALUES(?,?,?,?,?)", tuple(job[key] for key in
                    ("id", "source", "source_id", "url", "raw")))
        con.execute("INSERT INTO posting_details VALUES(?,?)", (job["id"], job["html"]))
    return path, job


def client(service=None):
    app = FastAPI()
    app.include_router(formats.router)
    app.state.posting_formats = service
    return TestClient(app)


def test_get_uses_exact_source_key_without_sql_writes_or_new_inference(tmp_path, monkeypatch):
    job, analysis = sample()
    job.update(id=31, source="source:Mixed", source_id="A-001")
    path, job = database(tmp_path, job)
    calls, statements = [], []

    def read(rows):
        calls.append(copy.deepcopy(rows))
        return {31: analysis}

    monkeypatch.setattr(formats.central_analysis, "read", read)
    original_connect = sqlite3.connect

    def read_only_connect(target, *args, **kwargs):
        assert str(target).endswith("?mode=ro") and kwargs.get("uri") is True
        con = original_connect(target, *args, **kwargs)
        con.set_trace_callback(statements.append)
        return con

    monkeypatch.setattr(sqlite3, "connect", read_only_connect)
    before = path.read_bytes()
    response = client(formats.FormatService(path)).get("/api/v1/posting-formats/31")
    assert response.status_code == 200
    assert calls == [[job]]
    result = response.json()
    assert result["status"] == "ready"
    assert result["result"]["analysisSource"] == "central_mysql"
    assert result["result"]["modelCalls"] == 0
    assert result["analysis"]["inputSnapshotVerified"] is False
    assert result["analysis"]["publicationAllowed"] is False
    assert statements and all(statement.lstrip().startswith("SELECT") for statement in statements)
    assert path.read_bytes() == before


def test_rejects_post_and_missing_service_or_posting(tmp_path):
    path, _ = database(tmp_path)
    assert client().get("/api/v1/posting-formats/1").status_code == 404
    enabled = client(formats.FormatService(path))
    assert enabled.get("/api/v1/posting-formats/9999").status_code == 404
    assert enabled.post("/api/v1/posting-formats/1").status_code == 405


def test_image_does_not_read_analysis_and_returns_only_original_image(tmp_path):
    job, _ = sample()
    job["html"] = '<img src="https://example.com/posting.png" width="600" height="1200">'
    path, _ = database(tmp_path, job)
    result = client(formats.FormatService(path)).get("/api/v1/posting-formats/1").json()
    assert result["status"] == "ready" and result["inputType"] == "image"
    assert result["result"]["fields"] == result["result"]["blocks"] == []
    assert result["result"]["images"][0]["url"] == "https://example.com/posting.png"
    assert result["result"]["modelCalls"] == 0


@pytest.mark.parametrize("url", [
    "file:///tmp/poster.png", "data:image/png;base64,YQ==", "javascript:alert(1)", "/relative.png",
    "http://127.0.0.1/a", "https://10.0.0.1/a", "https://192.168.0.1/a", "http://[::1]/a",
    "https://localhost/a", "https://foo.local/a", "https://foo.internal/a",
    "https://user:password@example.com/a", "https://example.com:444/a", "https://example.com:invalid/a",
    "https://[invalid", "http://127.1/a", "http://127.0.0.1./a", "http://localhost./a", "http://0x7f.0.0.1/a",
    "http://127%2e0%2e0%2e1/a", "http://127。0。0。1/a", "http://0177.0.0.1/a",
    "http://127.0.0.1\\example.com/a", "http://127.0.0.1%5cexample.com/a",
])
def test_image_url_rejects_local_credentialed_or_invalid_addresses(url):
    assert formats.safe_image_url(url) is False


@pytest.mark.parametrize("status,expected", [("pending", "pending"), ("failed", "error")])
def test_central_pending_and_failed_are_not_promoted_to_ready(tmp_path, monkeypatch, status, expected):
    path, _ = database(tmp_path)
    response = {"status": status, "label": None, "lookupState": "analysis_missing", "inputMatchesPosting": None}
    monkeypatch.setattr(formats.central_analysis, "read", lambda rows: {1: response})
    result = client(formats.FormatService(path)).get("/api/v1/posting-formats/1").json()
    assert result["status"] == expected
    assert result["analysis"]["status"] == status and result["result"] is None


def test_central_unavailable_is_503_without_connection_detail(tmp_path, monkeypatch):
    path, _ = database(tmp_path)

    def unavailable(rows):
        raise formats.central_analysis.AnalysisUnavailable("SENSITIVE_CONNECTION_DETAIL")

    monkeypatch.setattr(formats.central_analysis, "read", unavailable)
    response = client(formats.FormatService(path)).get("/api/v1/posting-formats/1")
    assert response.status_code == 503 and "SENSITIVE_CONNECTION_DETAIL" not in response.text


def test_invalid_central_label_is_error(tmp_path, monkeypatch):
    path, _ = database(tmp_path)
    response = {"status": "ok", "label": {}, "inputMatchesPosting": True}
    monkeypatch.setattr(formats.central_analysis, "read", lambda rows: {1: response})
    result = client(formats.FormatService(path)).get("/api/v1/posting-formats/1").json()
    assert result["status"] == "error" and result["analysis"]["status"] == "failed"
    assert result["analysis"]["lookupState"] == "invalid_table_analysis" and result["result"] is None


def test_structured_pending_uses_source_contract_without_claiming_analysis_success(tmp_path, monkeypatch):
    job, _ = sample()
    job.update(source="group:kakao", raw=json.dumps({"freeTextFlag": False, "employeeTypeName": "정규직"}))
    path, _ = database(tmp_path, job)
    response = {"status": "pending", "label": None, "lookupState": "posting_missing", "inputMatchesPosting": None}
    monkeypatch.setattr(formats.central_analysis, "read", lambda rows: {1: response})
    result = client(formats.FormatService(path)).get("/api/v1/posting-formats/1").json()
    assert result["status"] == "pending" and result["analysis"]["status"] == "pending"
    assert result["result"]["displaySource"] == "structured_source"
    assert result["result"]["analysis"]["status"] == "pending"
    assert result["result"]["blocks"] == result["result"]["warnings"] == []


def test_missing_or_invalid_source_does_not_request_model_results(tmp_path):
    job, _ = sample()
    job["html"] = ""
    path, _ = database(tmp_path, job)
    assert client(formats.FormatService(path)).get("/api/v1/posting-formats/1").json()["status"] == "unavailable"
    with sqlite3.connect(path) as con:
        con.execute("UPDATE postings SET raw='not-json'")
    assert client(formats.FormatService(path)).get("/api/v1/posting-formats/1").json()["status"] == "unavailable"


@pytest.mark.parametrize("enabled", [True, False])
def test_content_contract_exposes_format_url_only_when_enabled(monkeypatch, enabled):
    from app import main

    monkeypatch.setattr(main, "FORMAT_ENABLED", enabled)
    monkeypatch.setattr(main, "read_content", lambda *_: ({1: ("ok", "<p>원문</p>")}, {1: {}}))
    monkeypatch.setattr(main.details, "get_questions", lambda *_: {})
    monkeypatch.setattr(main.images, "rewrite", lambda _con, html, _base: html)
    monkeypatch.setattr(main, "_image_url", lambda _: None)
    item = {"positions": [{"rowId": 1}]}
    main._attach_content(None, item)
    assert ("formatUrl" in item["positions"][0]) is enabled
    if enabled:
        assert item["positions"][0]["formatUrl"] == "/api/v1/posting-formats/1"
    assert "원문" in item["positions"][0]["content"]
