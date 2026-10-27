"""공고 분석 묶음 결과 넣기와 조회 API. 모델·GPU 없이 합성 결과로 검증한다."""
import json

from collector import analysis, db

LABEL = {"schema_version": "posting-extract.v3", "title": {"value": "백엔드 개발자", "state": "known", "evidence_ids": ["e1"]},
         "jobs": [], "evidence": []}


def write_jsonl(path, rows):
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    return path


def setup_db(tmp_path, monkeypatch):
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    con = db.connect()
    db.upsert(con, "rallit", "1", "백엔드 개발자", "B사", "https://b/1", posted="2026-10-01", due="2099-10-30")
    db.upsert(con, "rallit", "2", "프론트엔드 개발자", "C사", "https://c/2", posted="2026-10-01", due="2099-10-30")
    con.commit()
    return con, path


def test_import_keeps_success_over_retry_failure(tmp_path, monkeypatch):
    con, _ = setup_db(tmp_path, monkeypatch)
    labels = write_jsonl(tmp_path / "labels.jsonl", [
        {"id": 1, "status": "failed", "error": "incomplete_generation:length", "model": "m"},
        {"id": 1, "status": "ok", "label": LABEL, "model": "m", "prompt_version": "teacher-v3.2", "created_at": "t1"},
        {"id": 1, "status": "failed", "error": "later failure", "model": "m"},
        {"id": 2, "status": "ok", "label": {**LABEL, "schema_version": "other"}, "model": "m"},
        {"id": 99, "status": "ok", "label": LABEL, "model": "m"},
    ])
    manifest = write_jsonl(tmp_path / "manifest.jsonl", [{"id": 1, "source": "rallit", "mode": "text", "meta": {"url": "https://b/1"}}])
    counts = analysis.import_file(con, labels, manifest, "20261026", log=lambda *_: None)
    assert counts == {"ok": 1, "failed": 1, "not_in_db": 1, "remapped": 0}
    got = analysis.read(con, [1, 2, 3])
    assert got[1]["status"] == "ok" and got[1]["label"]["title"]["value"] == "백엔드 개발자"
    assert got[1]["inputMatchesPosting"] is True and got[1]["inputMode"] == "text"
    assert got[2]["status"] == "failed" and got[2]["label"] is None and got[2]["error"].startswith("schema_version")
    assert 3 not in got
    assert analysis.status(con) == [{"run": "20261026", "status": "failed", "count": 1},
                                    {"run": "20261026", "status": "ok", "count": 1}]


def test_import_remaps_by_source_and_url(tmp_path, monkeypatch):
    # 다른 곳에서 받은 수집 DB라 행 번호가 다르면 출처+공고 주소로 다시 찾고, 못 찾으면 넣지 않는다
    con, _ = setup_db(tmp_path, monkeypatch)
    labels = write_jsonl(tmp_path / "labels.jsonl", [{"id": 7, "status": "ok", "label": LABEL, "model": "m"},
                                                     {"id": 1, "status": "ok", "label": LABEL, "model": "m"}])
    manifest = write_jsonl(tmp_path / "manifest.jsonl", [
        {"id": 7, "source": "rallit", "mode": "text", "meta": {"url": "https://c/2"}},
        {"id": 1, "source": "rallit", "mode": "text", "meta": {"url": "https://gone/1"}}])
    counts = analysis.import_file(con, labels, manifest, "r", log=lambda *_: None)
    assert counts == {"ok": 1, "failed": 0, "not_in_db": 1, "remapped": 1}
    assert set(analysis.read(con, [1, 2])) == {2}


def test_read_without_table_is_empty(tmp_path, monkeypatch):
    con, _ = setup_db(tmp_path, monkeypatch)
    assert analysis.read(con, [1]) == {} and analysis.status(con) == []


def test_analysis_route(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    con, path = setup_db(tmp_path, monkeypatch)
    monkeypatch.setattr(main, "DB_PATH", path)
    # 다른 시험이 만든 공고 목록 캐시를 쓰지 않게 비운다 (서명이 같으면 다른 DB의 목록이 나온다)
    monkeypatch.setattr(main, "_list_cache", {})
    main.details.connect().close()
    labels = write_jsonl(tmp_path / "labels.jsonl", [{"id": 1, "status": "ok", "label": LABEL, "model": "m"}])
    manifest = write_jsonl(tmp_path / "manifest.jsonl", [{"id": 1, "source": "rallit", "mode": "text", "meta": {"url": "https://b/1"}}])
    analysis.import_file(con, labels, manifest, "20261026", log=lambda *_: None)
    # 분석 뒤 공고 주소가 바뀐 경우
    con.execute("UPDATE postings SET url='https://b/1-new' WHERE id=1")
    con.commit()
    from collector import dedup
    dedup.build(con)
    con.close()
    client = TestClient(main.app)
    # API는 중앙 MySQL 소비자를 사용한다. 이 시험은 기존 경로·공고 ID 호환을 확인한다.
    def central_read(rows):
        assert rows[0]["source"] == "rallit"
        if rows[0]["source_id"] == "1":
            return {1: {"status": "failed", "label": None, "inputMatchesPosting": False,
                        "error": "ANALYSIS_INPUT_MISMATCH"}}
        return {}
    monkeypatch.setattr(main.central_analysis, "read", central_read)
    body = client.get("/api/v1/job-postings/rallit-1/analysis").json()
    assert body["postingId"] == "rallit-1" and "검수 전" in body["notice"]
    pos = body["positions"][0]
    assert pos["status"] == "failed" and pos["label"] is None
    # 분석할 때 본 주소와 지금 공고 주소가 다르면 알린다
    assert pos["inputMatchesPosting"] is False
    assert client.get("/api/v1/job-postings/rallit-2/analysis").json()["positions"][0] == {
        "positionId": "rallit-2-1", "rowId": 2, "status": "pending", "label": None,
        "lookupState": "local_posting_changed", "inputMatchesPosting": None,
        "inputSnapshotVerified": False, "publicationAllowed": False}
    assert client.get("/api/v1/job-postings/none/analysis").status_code == 404
