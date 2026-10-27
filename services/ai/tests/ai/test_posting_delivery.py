"""원문 조회가 느린 수집·운영 잠금·실패에 묶이지 않는지 확인한다. GPU/외부망 없음."""
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

import pytest
from fastapi.testclient import TestClient

from app.ai.posting_delivery import CollectionBusy, RefreshWorker, collection_slot, read_content, refresh_existing
from collector import db, details


@pytest.fixture
def database(tmp_path, monkeypatch):
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    with closing(details.connect()) as con:
        for i in range(1, 5):
            db.upsert(con, "rallit", str(i), f"합성 개발 직무 {i}", "합성회사", "https://example.test/job",
                      posted="2026-10-01", due="2099-10-30")
        con.commit()
    return path


def wait_idle(worker):
    with worker.condition:
        assert worker.condition.wait_for(lambda: not worker.jobs, timeout=3)


def test_stale_body_is_returned_while_slow_refresh_is_still_running(database):
    entered, release = threading.Event(), threading.Event()

    def slow(*_):
        entered.set()
        assert release.wait(3)

    worker = RefreshWorker(refresh=slow)
    try:
        with closing(sqlite3.connect(database)) as con:
            details.save(con, 1, "ok", "<p>기존 원문</p>")
            con.execute("UPDATE posting_details SET version=2 WHERE posting_id=1")
            con.commit()
            stored, meta = read_content(con, [1], worker)
        assert entered.wait(1)
        assert not release.is_set()
        assert stored[1] == ("ok", "<p>기존 원문</p>")
        assert meta[1]["state"] == "stale"
        assert meta[1]["storedVersion"] == 2
        assert meta[1]["refreshState"] == "queued"
    finally:
        release.set()
        worker.close()


@pytest.mark.parametrize("status", ["ok", "empty", "error", "blocked"])
def test_current_stored_result_is_not_promoted_or_retried(database, status):
    class NoRefresh:
        def request(self, *_):
            pytest.fail("최신 형식의 저장 상태나 차단 원문을 임의 재시도하면 안 됨")

    with closing(sqlite3.connect(database)) as con:
        details.save(con, 1, status, "<p>원문</p>" if status == "ok" else None)
        if status == "blocked":
            con.execute("UPDATE posting_details SET version=2 WHERE posting_id=1")
        con.commit()
        stored, meta = read_content(con, [1], NoRefresh())
    assert stored[1][0] == status
    assert meta[1]["state"] == "stored"
    assert meta[1]["refreshState"] == "not_needed"


def test_missing_rows_are_pending_and_only_two_unique_refreshes_are_requested(database):
    called = []

    class Queue:
        def request(self, path, row_id):
            called.append(row_id)
            return "queued"

    with closing(sqlite3.connect(database)) as con:
        stored, meta = read_content(con, [1, 1, 2, 3, 4], Queue())
        assert read_content(con, []) == ({}, {})
    assert called == [1, 2]
    assert all(value == ("pending", None) for value in stored.values())
    assert meta[3]["state"] == "missing"
    assert meta[3]["refreshState"] == "deferred"


def test_worker_deduplicates_and_bounds_active_plus_queued_jobs(database):
    entered, release = threading.Event(), threading.Event()
    calls = []

    def slow(path, row_id):
        calls.append(row_id)
        entered.set()
        assert release.wait(3)

    worker = RefreshWorker(refresh=slow, capacity=2)
    try:
        assert worker.request(database, 1) == "queued"
        assert entered.wait(1)
        assert worker.request(database, 1) == "running"
        assert worker.request(database, 2) == "queued"
        assert worker.request(database, 3) == "deferred"
        release.set()
        wait_idle(worker)
        assert calls == [1, 2]
    finally:
        release.set()
        worker.close()
    assert worker.request(database, 4) == "deferred"


def test_scheduled_collection_lock_defers_worker_without_blocking_reads(database, monkeypatch):
    called = threading.Event()
    monkeypatch.setattr(details, "fetch_one", lambda *_: called.set())
    worker = RefreshWorker(retry_seconds=0.02)
    try:
        with collection_slot(database):
            with pytest.raises(CollectionBusy), collection_slot(database):
                pytest.fail("운영 잠금 중복 획득")
            assert worker.request(database, 1) == "queued"
            assert not called.wait(0.1)
            with closing(sqlite3.connect(database)) as con:
                assert con.execute("SELECT COUNT(*) FROM postings").fetchone()[0] == 4
        assert called.wait(2)
        wait_idle(worker)
    finally:
        worker.close()


def test_refresh_exception_is_cooled_down_and_does_not_log_source_text(database, capsys):
    def fail(*_):
        raise RuntimeError("SECRET_SOURCE_BODY https://private.example")

    worker = RefreshWorker(refresh=fail)
    try:
        worker.request(database, 1)
        wait_idle(worker)
        assert worker.request(database, 1) == "deferred"
        output = capsys.readouterr().out
        assert "RuntimeError" in output and "SECRET" not in output and "https:" not in output
        with closing(sqlite3.connect(database)) as con:
            assert read_content(con, [1])[0][1] == ("pending", None)
    finally:
        worker.close()


def test_existing_parser_rechecks_state_after_queue_wait(database, monkeypatch):
    with closing(sqlite3.connect(database)) as con:
        details.save(con, 1, "ok", "<p>정기 수집 완료</p>")
        con.commit()
    monkeypatch.setattr(details, "fill_without_browser", lambda *_: pytest.fail("완료된 원문 재수집"))
    refresh_existing(database, 1)
    with closing(sqlite3.connect(database)) as con:
        assert read_content(con, [1])[0][1] == ("ok", "<p>정기 수집 완료</p>")


def test_http_returns_before_fetch_and_subsequent_read_observes_saved_result(database, monkeypatch):
    from app import main

    entered, release = threading.Event(), threading.Event()

    def slow(path, row_id):
        entered.set()
        assert release.wait(4)
        with closing(sqlite3.connect(path)) as con:
            details.save(con, row_id, "ok", "<p>완료된 합성 원문</p>")
            con.commit()

    worker = RefreshWorker(refresh=slow)
    monkeypatch.setattr(main, "RefreshWorker", lambda: worker)
    monkeypatch.setattr(main, "DB_PATH", database)
    monkeypatch.setattr(main, "_warm", lambda: None)
    monkeypatch.setattr(main, "_list_cache", {})
    monkeypatch.setattr(main, "SYNC_REFRESH", True)
    try:
        with TestClient(main.app) as client, ThreadPoolExecutor(max_workers=1) as pool:
            request = pool.submit(client.get, "/api/v1/job-postings/rallit-1")
            assert entered.wait(2)
            try:
                response = request.result(timeout=1)
                assert response.status_code == 200
                pos = next(p for p in response.json()["positions"] if p["rowId"] == 1)
                assert pos["contentStatus"] == "pending" and pos["content"] is None
            finally:
                release.set()
            wait_idle(worker)
            pos = next(p for p in client.get("/api/v1/job-postings/rallit-1").json()["positions"] if p["rowId"] == 1)
            assert pos["contentStatus"] == "ok"
            assert pos["content"] == "<p>완료된 합성 원문</p>"
            assert pos["contentDelivery"]["state"] == "stored"
    finally:
        release.set()
        worker.close()
