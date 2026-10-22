"""배포 준비 상태는 DB 파일 유무뿐 아니라 실제 조회 가능 여부로 판정한다."""
import sqlite3

from fastapi.testclient import TestClient

from app import main
from collector import db


def test_missing_or_incomplete_database_is_not_ready(tmp_path, monkeypatch):
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(main, "DB_PATH", path)
    client = TestClient(main.app)

    response = client.get("/health")
    assert response.status_code == 503
    assert response.json()["db"] is False
    assert not path.exists()

    with sqlite3.connect(path) as con:
        con.execute("CREATE TABLE postings (id INTEGER PRIMARY KEY)")
    assert client.get("/health").status_code == 503


def test_startup_initializes_empty_schema_and_reports_actual_count(tmp_path, monkeypatch):
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(main, "DB_PATH", path)
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(main, "_warm", lambda: None)

    with TestClient(main.app) as client:
        assert client.get("/health").json() == {"status": "ok", "db": True, "postings": 0}
        assert client.get("/api/v1/job-postings").json() == {"items": [], "total": 0}
        with sqlite3.connect(path) as con:
            db.upsert(con, "test", "1", "배포 검증용 공고", "시험 회사", "https://example.com/job")
        assert client.get("/health").json()["postings"] == 1
