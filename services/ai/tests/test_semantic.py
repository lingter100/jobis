"""하이브리드 시맨틱 검색 시험. 임베딩 모델 대신 뜻을 흉내 낸 가짜 벡터를 쓴다 (모델을 받지 않는다)."""
import numpy as np

from app import job_postings as jp
from app import semantic
from collector import db, details

# 같은 뜻 묶음: 'AI·인공지능·머신러닝'은 같은 방향, '물류·창고'는 다른 방향
TOPICS = {"ai": ("ai", "인공지능", "머신러닝", "llm"), "logistics": ("물류", "창고", "배송"), "sales": ("영업", "세일즈")}


def fake_embed(texts):
    out = []
    for text in texts:
        v = np.zeros(semantic.DIM, dtype=np.float32)
        for i, words in enumerate(TOPICS.values()):
            v[i] = sum(w in text.lower() for w in words)
        v[10] = 0.01
        out.append(v / np.linalg.norm(v))
    return np.array(out)


def _items(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(semantic, "embed", fake_embed)
    con = details.connect()
    rows = [("1", "머신러닝 엔지니어", "A사"), ("2", "인공지능 연구원", "B사"), ("3", "물류센터 관리", "C사"),
            ("4", "창고 배송 관리자", "D사"), ("5", "B2B 영업", "E사")]
    for sid, title, org in rows:
        db.upsert(con, "rallit", sid, title, org, f"https://x/{sid}", posted="2026-10-01", due="2099-10-30")
    con.commit()
    from datetime import date
    return con, jp.list_job_postings(con, since=date(2026, 10, 1))


def test_tokenize_korean_bigrams_and_words():
    assert semantic.tokenize("AI 백엔드") == ["ai", "백엔", "엔드"]


def test_incremental_update_only_new_or_changed(tmp_path, monkeypatch):
    con, items = _items(tmp_path, monkeypatch)
    assert semantic.update(con, items, log=lambda *_: None)["embedded"] == 5
    assert semantic.update(con, items, log=lambda *_: None)["embedded"] == 0


def test_hybrid_finds_by_meaning_and_similar(tmp_path, monkeypatch):
    con, items = _items(tmp_path, monkeypatch)
    semantic.update(con, items, log=lambda *_: None)
    index = semantic.Index(con, items)
    # '인공지능'이라는 단어가 없는 '머신러닝 엔지니어'도 뜻으로 찾는다 (키워드만으로는 못 찾음)
    assert "A사" not in [p["companyName"] for p in index.search("인공지능", 5, mode="bm25")]
    found = index.search("인공지능", 2)
    assert {"A사", "B사"} <= {p["companyName"] for p in found}
    assert all(p["matchedPositions"] for p in found)
    ai = next(p for p in items if p["companyName"] == "A사")
    assert index.similar(ai, 1)[0]["companyName"] == "B사"


def test_eval_reports_each_mode(tmp_path, monkeypatch):
    con, items = _items(tmp_path, monkeypatch)
    semantic.update(con, items, log=lambda *_: None)
    report = semantic.evaluate(semantic.Index(con, items))
    assert set(report) == {"bm25", "vector", "hybrid"} and all(0 <= v <= 1 for v in report.values())


def test_search_and_similar_routes(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main
    con, items = _items(tmp_path, monkeypatch)
    semantic.update(con, items, log=lambda *_: None)
    monkeypatch.setattr(main, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(main, "_list_cache", {})
    client = TestClient(main.app)
    found = client.get("/api/v1/job-postings/search", params={"q": "인공지능", "limit": 2}).json()
    assert {p["companyName"] for p in found["items"]} == {"A사", "B사"}
    ai_id = next(p["id"] for p in found["items"] if p["companyName"] == "A사")
    assert client.get(f"/api/v1/job-postings/{ai_id}/similar", params={"limit": 1}).json()["items"][0]["companyName"] == "B사"
    assert client.get("/api/v1/job-postings/search").status_code == 422


def test_no_vectors_uses_keywords_without_loading_model(tmp_path, monkeypatch):
    con, items = _items(tmp_path, monkeypatch)

    def forbidden(_):
        raise AssertionError("색인 없는 조회가 모델을 로드하면 안 됨")

    monkeypatch.setattr(semantic, "embed", forbidden)
    index = semantic.Index(con, items)
    assert index.search("머신러닝", 2)[0]["companyName"] == "A사"
    assert index.search("머신러닝", mode="vector") == []
    con.close()


def test_search_excludes_closed_postings_but_calendar_keeps_history(tmp_path, monkeypatch):
    from datetime import date, timedelta

    from fastapi.testclient import TestClient

    from app import main

    con, _ = _items(tmp_path, monkeypatch)
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    db.upsert(con, "rallit", "closed", "머신러닝 연구원", "마감기업", "https://example.com/closed",
              posted=(date.today() - timedelta(days=7)).isoformat(), due=yesterday)
    con.commit()
    con.close()
    monkeypatch.setattr(main, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(main, "_list_cache", {})
    client = TestClient(main.app)
    assert any(p["companyName"] == "마감기업" for p in client.get("/api/v1/job-postings").json()["items"])
    results = client.get("/api/v1/job-postings/search", params={"q": "머신러닝"}).json()["items"]
    assert results and all(p["companyName"] != "마감기업" for p in results)
    assert client.get("/api/v1/job-postings/rallit-closed/similar").status_code == 404
