"""매일 새 공고 분석의 GPU 작업자 대기열과 로컬 우선 조회 (S15P31B103-332, ADR-0148)."""
import json
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from app import analysis_lookup, analysis_worker, main, recommend, worker_auth
from app.ai import central_analysis
from collector import analysis, db

TOKEN = "a" * 64
NOW = datetime(2026, 11, 8, 12, 0, 0)


def unknown():
    return {"value": None, "state": "unknown", "evidence_ids": []}


def label(location=None):
    job = {key: unknown() for key in ("name", "career_level", "employment_type", "headcount")}
    job["location"] = {"value": location, "state": "known", "evidence_ids": ["e1"]} if location else unknown()
    job.update(requirements=[], preferred=[])
    evidence = [{"id": "e1", "kind": "text", "document_id": "d1", "start": 0, "end": len(location), "quote": location,
                 "verified": True}] if location else []
    return {"schema_version": "posting-extract.v3", "title": unknown(), "company_name": unknown(),
            "company_type": unknown(), "application_url": unknown(), "jobs": [job],
            "start": {"raw": unknown(), "precision": "unknown"}, "end": {"raw": unknown(), "precision": "unknown"},
            "questions": {"status": "complete", "items": []}, "evidence": evidence, "issues": []}


@pytest.fixture()
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    c = db.connect()
    for sid in ("1", "2", "3", "4", "5"):
        db.upsert(c, "rallit", sid, f"개발자 {sid}", "가사", f"https://x/{sid}", due="2099-10-30")
    c.commit()
    analysis.ensure(c)
    return c


def items_of(ids):
    return [{"id": f"rallit-{i}", "positions": [{"rowId": i, "id": f"rallit-{i}-1"}]} for i in ids]


def put(con, pid, status, url, analyzed_at="2026-11-08 11:00:00", lb=None, error="x"):
    con.execute("INSERT INTO posting_analysis VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (pid, "r", status, "m", "p", "v3.7", url, "text", json.dumps(lb) if lb else None, None,
                 None if status == "ok" else error, analyzed_at, analyzed_at))
    con.commit()


def test_pending_skips_done_and_recent_failures_newest_first(con):
    put(con, 1, "ok", "https://x/1", lb=label())
    put(con, 2, "failed", "https://x/2", analyzed_at="2026-11-07 10:00:00")   # 최근 실패 → 아직 다시 주지 않음
    put(con, 3, "failed", "https://x/3", analyzed_at="2026-11-01 10:00:00")   # 오래된 실패 → 다시 분석
    central = {("rallit", "4", "https://x/4")}                                 # 중앙에 이미 성공
    out, total, _ = analysis_worker.pending(con, items_of([1, 2, 3, 4, 5]), central, 10, now=NOW)
    assert [it["rowId"] for it in out] == [5, 3] and total == 2
    assert out[0] == {"rowId": 5, "positionId": "rallit-5-1", "postingId": "rallit-5", "source": "rallit",
                      "url": "https://x/5", "reason": "missing"}


def test_pending_requires_same_url_and_identity(con):
    put(con, 1, "ok", "https://old/1", lb=label())                # 주소가 바뀐 공고의 예전 분석은 인정하지 않는다
    items = items_of([1, 2])
    items[1]["positions"][0]["id"] = "rallit-999-1"               # 목록 캐시와 행이 어긋나면 내주지 않는다
    out, _, _ = analysis_worker.pending(con, items, set(), 10, now=NOW)
    assert [it["rowId"] for it in out] == [1]


def test_store_validates_and_never_downgrades_ok(con):
    put(con, 1, "ok", "https://x/1", lb=label("서울"))
    result = analysis_worker.store(con, "run1", "8b", "p", "v3.7", [
        {"rowId": 1, "url": "https://x/1", "status": "failed", "error": "timeout"},          # 성공을 실패로 덮지 않음
        {"rowId": 2, "url": "https://other/2", "status": "ok", "label": label()},             # 주소 불일치
        {"rowId": 3, "url": "https://x/3", "status": "ok", "label": {"schema_version": "x"}},  # 형식 불가 → 실패 기록
        {"rowId": 4, "url": "https://x/4", "status": "ok", "label": label("부산"), "inputMode": "image"},
        {"rowId": 99, "url": "https://x/99", "status": "ok", "label": label()},
    ], now=NOW)
    assert result == {"stored": 1, "failedRecorded": 1,
                      "rejected": {"keeps_existing_ok": 1, "url_mismatch": 1, "posting_missing": 1}}
    rows = dict(con.execute("SELECT posting_id, status FROM posting_analysis").fetchall())
    assert rows == {1: "ok", 3: "failed", 4: "ok"}
    assert con.execute("SELECT error FROM posting_analysis WHERE posting_id=3").fetchone()[0] == "unsupported_schema"


def test_lookup_prefers_local_and_survives_central_outage(con, monkeypatch):
    put(con, 1, "ok", "https://x/1", lb=label("서울"))
    put(con, 2, "ok", "https://old/2", lb=label("부산"))           # 주소 불일치 → 로컬로 쓰지 않음
    rows = [{"id": i, "source": "rallit", "source_id": str(i), "url": f"https://x/{i}"} for i in (1, 2)]
    local = analysis_lookup.local_results(con, rows)
    assert list(local) == [1] and local[1]["lookupState"] == "stored_local" and local[1]["status"] == "ok"

    def down(_rows):
        raise central_analysis.AnalysisUnavailable()
    monkeypatch.setattr(central_analysis, "read", down)
    found = analysis_lookup.read(local, rows)
    assert found[1]["status"] == "ok" and found[2]["lookupState"] == "central_unavailable"
    with pytest.raises(central_analysis.AnalysisUnavailable):
        analysis_lookup.read({}, rows[1:])


def test_recommend_facts_merge_local_and_central(con, monkeypatch):
    put(con, 1, "ok", "https://x/1", lb=label("서울 강남구"))
    asked = []

    def central(_con, ids):
        asked.append(list(ids))
        return {2: recommend.compact(label("부산"))}, 0
    monkeypatch.setattr(recommend, "_central_facts", central)
    facts, source = recommend.load_facts(con, [1, 2])
    assert asked == [[2]] and source == "local+central_mysql"
    assert facts[1]["regions"] == ["서울"] and facts[2]["regions"] == ["부산"]


@pytest.fixture()
def client(con, monkeypatch):
    monkeypatch.setattr(main, "POSTING_ANALYSIS_WORKER_TOKEN_SHA256", worker_auth.digest(TOKEN))
    monkeypatch.setattr(main, "_connect", lambda: db.connect())
    monkeypatch.setattr(main, "_cache_entry", lambda _con, since=None, until=None: {"items": items_of([1, 2, 3])})
    monkeypatch.setattr(analysis_worker, "central_ok_keys", lambda: {("rallit", "2", "https://x/2")})
    return TestClient(main.app)


def test_worker_routes_hide_without_token_even_for_bad_body(client):
    assert client.get("/api/v1/analysis-worker/pending").status_code == 404
    bad = client.post("/api/v1/analysis-worker/results", json={"nope": 1},
                      headers={"x-analysis-worker-token": "wrong"})
    assert bad.status_code == 404                                   # 본문 검사(422)보다 인증이 먼저다


def test_worker_round_trip(client):
    headers = {"x-analysis-worker-token": TOKEN}
    body = client.get("/api/v1/analysis-worker/pending?limit=5", headers=headers).json()
    assert [it["rowId"] for it in body["items"]] == [3, 1] and body["total"] == 2
    sent = client.post("/api/v1/analysis-worker/results", headers=headers, json={
        "run": "daily-20261108", "model": "8b-g1-500", "promptVersion": "teacher-v3.2", "postprocessVersion": "v3.7",
        "items": [{"rowId": 3, "url": "https://x/3", "status": "ok", "inputMode": "text", "label": label("대구")}]})
    assert sent.status_code == 200 and sent.json()["stored"] == 1
    after = client.get("/api/v1/analysis-worker/pending", headers=headers).json()
    assert [it["rowId"] for it in after["items"]] == [1] and after["local"] == {"ok": 1}


def test_central_outage_makes_worker_wait(client, monkeypatch):
    def down():
        raise central_analysis.AnalysisUnavailable("ANALYSIS_SOURCE_BUSY")
    monkeypatch.setattr(analysis_worker, "central_ok_keys", down)
    r = client.get("/api/v1/analysis-worker/pending", headers={"x-analysis-worker-token": TOKEN})
    assert r.status_code == 503 and r.headers["retry-after"] == "300"


def test_missing_content_is_retried_sooner_than_model_failures(con):
    # 원문이 없던 공고는 수집기가 곧 원문을 받으므로 6시간 뒤 다시, 모델 실패는 3일 뒤 다시
    put(con, 1, "failed", "https://x/1", analyzed_at="2026-11-08 05:00:00", error="no_input:no_content")
    put(con, 2, "failed", "https://x/2", analyzed_at="2026-11-08 05:00:00", error="incomplete_generation:length")
    put(con, 3, "failed", "https://x/3", analyzed_at="2026-11-08 09:00:00", error="no_input:short_text_no_image")
    out, _, _ = analysis_worker.pending(con, items_of([1, 2, 3]), set(), 10, now=NOW)
    assert [it["rowId"] for it in out] == [1]


def test_old_versions_are_reanalyzed_after_missing_ones(con):
    # 1: 중앙 v3.5 → 다시 분석(stale), 2: 중앙 v3.7 → 그대로, 3: 중앙 v4.4 → 목록에 없는 버전이라 그대로,
    # 4: 중앙 v3.5지만 로컬에 새 분석(v3.7)이 이미 있음 → 그대로, 5: 분석 없음 → 먼저(missing)
    central = {("rallit", "1", "https://x/1"): "v3.5", ("rallit", "2", "https://x/2"): "v3.7",
               ("rallit", "3", "https://x/3"): "v4.4", ("rallit", "4", "https://x/4"): "v3.5"}
    put(con, 4, "ok", "https://x/4", lb=label())
    out, total, kinds = analysis_worker.pending(con, items_of([1, 2, 3, 4, 5]), central, 10, now=NOW, reanalyze=["v3.5"])
    assert [(it["rowId"], it["reason"]) for it in out] == [(5, "missing"), (1, "stale")]
    assert total == 2 and kinds == {"missing": 1, "stale": 1}
    out, _, kinds = analysis_worker.pending(con, items_of([1, 2, 3, 4, 5]), central, 10, now=NOW)
    assert [it["rowId"] for it in out] == [5] and kinds == {"missing": 1, "stale": 0}   # 요청하지 않으면 옛 분석은 그대로


def test_pending_endpoint_accepts_reanalyze_versions(client, monkeypatch):
    monkeypatch.setattr(analysis_worker, "central_ok_keys", lambda: {("rallit", "2", "https://x/2"): "v3.5"})
    headers = {"x-analysis-worker-token": TOKEN}
    body = client.get("/api/v1/analysis-worker/pending?reanalyze=v3.5", headers=headers).json()
    assert [(it["rowId"], it["reason"]) for it in body["items"]] == [(3, "missing"), (1, "missing"), (2, "stale")]
    assert body["missing"] == 2 and body["stale"] == 1
    assert client.get("/api/v1/analysis-worker/pending?reanalyze=drop", headers=headers).status_code == 422
