"""중앙 분석 조회 경계. 외부 접속·실제 공고 없이 합성 자료로 검증한다."""
import copy
import json
import ssl
from datetime import datetime, timedelta

import pymysql
import pytest

from app.ai import central_analysis as ca

STAMP = datetime(2026, 10, 27, 1)
LABEL = {"schema_version": "posting-extract.v3", "questions": {"status": "complete", "items": []},
         "title": {"state": "unknown", "value": None, "evidence_ids": []},
         "evidence": [{"id": "e1", "kind": "image", "verified": False}]}


def local(**changes):
    return {"id": 200, "source": "sample", "source_id": "job-1", "url": "https://example.org/1", **changes}


def stored(**changes):
    return {"posting_id": 999, "source": "sample", "source_id": "job-1", "url": "https://example.org/1",
            "input_url": "https://example.org/1", "posting_synced_at": STAMP, "analysis_synced_at": STAMP,
            "status": "ok", "run": "synthetic", "model": "synthetic", "prompt_version": "test",
            "postprocess_version": "test", "input_mode": "image", "analyzed_at": "2026-10-27T00:00:00",
            "label": json.dumps(LABEL), "label_too_large": False, "error": None, **changes}


def read(monkeypatch, rows, locals=None, watermark=STAMP):
    monkeypatch.setattr(ca, "_fetch", lambda keys: (rows, watermark))
    return ca.read(locals or [local()])[200]


def test_stable_key_not_database_row_id_and_no_fact_promotion(monkeypatch):
    row = stored()
    before = copy.deepcopy(row)
    result = read(monkeypatch, [row, stored(source="another", posting_id=200)])
    assert result["status"] == "ok" and result["label"] == LABEL
    assert result["inputMatchesPosting"] is True
    assert result["inputSnapshotVerified"] is result["publicationAllowed"] is False
    assert row == before  # 빈 문항, unknown, 미검수 이미지 근거를 그대로 보존


@pytest.mark.parametrize("change", [{"input_url": None}, {"input_url": "https://example.org/old"},
                                    {"url": "https://example.org/other"}])
def test_mismatched_or_missing_input_suppresses_label(monkeypatch, change):
    result = read(monkeypatch, [stored(**change)])
    assert result["status"] == "failed" and result["label"] is None
    assert result["inputMatchesPosting"] is False and result["error"] == "ANALYSIS_INPUT_MISMATCH"


def test_current_local_url_change_is_also_rejected(monkeypatch):
    assert read(monkeypatch, [stored()], [local(url="https://example.org/new")])["label"] is None


@pytest.mark.parametrize("changes", [{"label": "{invalid"}, {"label": "[]"}, {"label": "null"},
                                     {"label": '{"schema_version":"v2"}'}, {"label_too_large": True},
                                     {"status": "unexpected"}])
def test_corrupt_output_is_failed_not_pending(monkeypatch, changes):
    result = read(monkeypatch, [stored(**changes)])
    assert result["error"] == "ANALYSIS_INVALID_RESULT" and result["label"] is None


def test_model_failure_retained_even_with_label(monkeypatch):
    result = read(monkeypatch, [stored(status="failed", error="incomplete_generation:length")])
    assert result["status"] == "failed" and result["label"] is None
    assert result["error"] == "incomplete_generation:length"


@pytest.mark.parametrize("rows,reason", [([], "posting_missing"),
    ([stored(source="Sample")], "posting_missing"),
    ([stored(posting_id=None, analysis_synced_at=None)], "analysis_missing"),
    ([stored(analysis_synced_at=STAMP + timedelta(seconds=1))], "sync_in_progress"),
    ([stored(posting_synced_at=STAMP + timedelta(seconds=1))], "sync_in_progress")])
def test_missing_and_unfinished_sync_are_distinct(monkeypatch, rows, reason):
    result = read(monkeypatch, rows)
    assert result["status"] == "pending" and result["lookupState"] == reason


def test_no_completed_publish_cannot_be_exposed(monkeypatch):
    assert read(monkeypatch, [stored()], watermark=None)["lookupState"] == "sync_in_progress"


def test_duplicate_key_never_selects_arbitrary_result(monkeypatch):
    result = read(monkeypatch, [stored(), stored(posting_id=1000)])
    assert result["error"] == "ANALYSIS_IDENTITY_CONFLICT" and result["label"] is None


class FakeConnection:
    def __init__(self, fail=False):
        self.calls = []
        self.fail = fail
        self.closed = self.rolled_back = False

    def cursor(self):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def execute(self, sql, params=None):
        self.calls.append((sql, params))
        if self.fail and sql.startswith("SELECT"):
            raise pymysql.OperationalError(2003, "secret-host-and-password")

    def fetchone(self):
        return {"watermark": STAMP}

    def fetchall(self):
        return [stored()]

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


@pytest.mark.parametrize("fail", [False, True])
def test_read_only_transaction_and_connection_closed_on_failure(monkeypatch, fail):
    con = FakeConnection(fail)
    monkeypatch.setattr(ca, "_connect", lambda: con)
    if fail:
        with pytest.raises(ca.AnalysisUnavailable, match="^ANALYSIS_SOURCE_UNAVAILABLE$"):
            ca.read([local()])
    else:
        assert ca.read([local()])[200]["status"] == "ok"
    assert con.calls[:2] == [("SET SESSION TRANSACTION READ ONLY", None),
                            ("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY", None)]
    assert all(sql.startswith(("SELECT", "SET SESSION", "START TRANSACTION")) for sql, _ in con.calls)
    assert con.closed and con.rolled_back


def test_queries_batch_keys_with_parameters(monkeypatch):
    con = FakeConnection()
    monkeypatch.setattr(ca, "_connect", lambda: con)
    ca.read([local(), local(id=201, source_id="' OR 1=1 --")])
    sql, params = con.calls[-1]
    assert "OR 1=1" not in sql and "' OR 1=1 --" in params
    assert "BINARY p.source" in sql and "LIMIT %s" in sql
    assert len(con.calls) == 4  # 2 트랜잭션 설정 + watermark + 일괄 SELECT


def test_tls_identity_and_bounded_timeouts(monkeypatch):
    env = {"POSTING_ANALYSIS_MYSQL_" + k: "test" for k in ("HOST", "USER", "PASSWORD", "DATABASE")}
    monkeypatch.setattr(ca, "load_env", lambda: env)
    seen = {}
    monkeypatch.setattr(ca.pymysql, "connect", lambda **kwargs: seen.update(kwargs))
    ca._connect()
    assert seen["ssl"].verify_mode == ssl.CERT_REQUIRED and seen["ssl"].check_hostname
    assert seen["connect_timeout"] == seen["read_timeout"] == seen["write_timeout"] == 3
    assert seen["autocommit"] is False


def test_missing_config_never_falls_back_to_other_database(monkeypatch):
    monkeypatch.setattr(ca, "load_env", lambda: {"COLLECTOR_MYSQL_HOST": "wrong", "MYSQL_HOST": "wrong"})
    with pytest.raises(ca.AnalysisUnavailable, match="NOT_CONFIGURED"):
        ca.read([local()])


def test_busy_and_position_limit_are_bounded(monkeypatch):
    import threading
    slots = threading.BoundedSemaphore(1)
    slots.acquire()
    monkeypatch.setattr(ca, "_slots", slots)
    with pytest.raises(ca.AnalysisUnavailable, match="BUSY"):
        ca.read([local()])
    with pytest.raises(ca.AnalysisUnavailable, match="POSITION_LIMIT"):
        ca.read([local()] * 129)
    assert ca.read([]) == {}


def test_http_route_uses_central_result_and_reports_outage(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main
    from collector import db, dedup

    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(main, "DB_PATH", path)
    monkeypatch.setattr(main, "_list_cache", {})
    con = main.details.connect()
    db.upsert(con, "sample", "job-1", "합성 직무", "합성 회사", "https://example.org/1", due="2099-10-30")
    con.commit()
    assert not con.execute("SELECT name FROM sqlite_master WHERE name='posting_analysis'").fetchone()
    monkeypatch.setattr(ca, "_fetch", lambda keys: ([stored()], STAMP))
    client = TestClient(main.app)
    # 준비 안 된 목록을 조회하면서 중복 묶기 표를 생성하지 않는다.
    assert client.get("/api/v1/job-postings/sample-job-1/analysis").status_code == 503
    assert not con.execute("SELECT name FROM sqlite_master WHERE name='posting_groups'").fetchone()
    dedup.build(con)
    con.close()
    response = client.get("/api/v1/job-postings/sample-job-1/analysis")
    assert response.status_code == 200
    assert response.json()["analysisSource"] == "central_mysql"
    assert response.json()["positions"][0]["label"] == LABEL
    assert client.get("/api/v1/job-postings/absent/analysis").status_code == 404

    # 목록 캐시에 남은 행 ID를 다른 공고가 재사용해도 분석을 넘기지 않는다.
    con = db.connect()
    con.execute("UPDATE postings SET source_id='different' WHERE id=1")
    con.commit()
    changed = client.get("/api/v1/job-postings/sample-job-1/analysis").json()["positions"][0]
    assert changed["lookupState"] == "local_posting_changed" and changed["label"] is None
    con.execute("UPDATE postings SET source_id='job-1' WHERE id=1")
    con.commit()
    con.close()

    def unavailable(keys):
        raise ca.AnalysisUnavailable()
    monkeypatch.setattr(ca, "_fetch", unavailable)
    response = client.get("/api/v1/job-postings/sample-job-1/analysis")
    assert response.status_code == 503 and response.headers["Retry-After"] == "5"
    assert response.json()["detail"]["code"] == "ANALYSIS_SOURCE_UNAVAILABLE"
