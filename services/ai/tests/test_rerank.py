"""AI 정밀 추천: GPU 작업자 재순위 (S15P31B103-348, EXP-0170)."""
import threading
import time
from datetime import date

import pytest
from fastapi.testclient import TestClient

from app import main, nl_jobs, recommend, rerank, worker_auth
from app.job_postings import list_job_postings
from collector import db

TOKEN = "t" * 43
HEADERS = {"x-nl-worker-token": TOKEN}


def test_seeker_text_keeps_conditions_skills_keywords_and_cuts_experiences():
    text = rerank.seeker_text({"categories": ["전문·특수직"], "regions": ["부산"]},
                              {"skills": ["간호사 면허", "간호사 면허", " "], "keywords": ["병원"],
                               "experiences": ["병원에서 환자 돌보는 일", "가" * 5000, "나" * 5000]})
    lines = text.split("\n")
    assert lines[0] == "[구직자]"
    assert lines[1] == '조건: {"categories": ["전문·특수직"], "employmentTypes": [], "companyTypes": [], "regions": ["부산"]}'
    assert lines[2] == "기술: 간호사 면허" and lines[3] == "핵심어: 병원"
    assert lines[4].startswith("경험: 병원에서 환자 돌보는 일 / 가")
    assert len(text) <= rerank.MAX_SEEKER_CHARS
    assert rerank.seeker_text({}, {}).endswith("기술: 없음\n경험: 없음")


def _item(pid, title, keyword=False, rows=(1,)):
    return {"id": pid, "title": title, "companyName": f"{pid}회사", "companyType": "대기업",
            "positions": [{"id": f"{pid}-{r}", "rowId": r, "employmentTypes": ["신입"]} for r in rows],
            "recommendation": {"positions": [{"id": f"{pid}-{r}", "rowId": r, "name": f"직무{r}", "category": "IT·인터넷",
                                              "location": None} for r in rows],
                               "keywordMatched": keyword}}


def test_posting_text_uses_analysis_facts_and_limits_length():
    facts = {1: {"location": "서울 강남", "careers": ["신입"], "requirements": ["Python 개발 경험"] + ["요건" * 100] * 20,
                 "preferred": ["LLM 서비스 경험"]}}
    text = rerank.posting_text(_item("p1", "AI 엔지니어 채용"), facts.get)
    assert text.startswith("[공고]\n회사: p1회사 (대기업)\n제목: AI 엔지니어 채용\n")
    assert "- 직무: 직무1 | 분류: IT·인터넷 | 고용 형태: 신입 | 경력: 신입 | 근무지: 서울 강남" in text
    assert "자격요건: Python 개발 경험 / 요건" in text
    assert len(text) <= rerank.MAX_POSTING_CHARS
    assert "근무지: 정보 없음" in rerank.posting_text(_item("p2", "제목"), lambda _row: None)


def test_clean_rejects_bad_shape_and_too_few_scores():
    good = {"scores": [{"score": 7, "reason": "맞음", "evidence": "근거"}, {"score": 3}]}
    assert rerank.clean(good, 2)[1] == {"score": 3, "reason": "", "evidence": ""}
    assert rerank.clean(good, 3) is None                                 # 후보 수와 다르면 쓰지 않는다
    assert rerank.clean({"scores": []}, 0) is None
    assert rerank.clean(None, 2) is None
    bad = {"scores": [{"score": 11}, {"score": True}, {"score": "9"}, {"score": 5}, {"score": 6}]}
    assert rerank.clean(bad, 5) is None                                  # 점수 있는 후보가 80% 미만
    mostly = {"scores": [{"score": 1}, {"score": 2}, {"score": 3}, {"score": 4}, {"score": None}]}
    assert [o["score"] for o in rerank.clean(mostly, 5)] == [1, 2, 3, 4, None]


def test_apply_orders_by_keyword_group_then_score_and_hides_unverified_reason():
    items = [_item("a", "A", keyword=True), _item("b", "B", keyword=True), _item("c", "C"), _item("d", "D")]
    texts = ["[공고]\n제목: A\n  자격요건: Python 개발 경험", "[공고]\n제목: B", "[공고]\n제목: C", "[공고]\n제목: D"]
    judged = [{"score": 4, "reason": "Python 경험이 요건과 맞음", "evidence": "Python  개발 경험"},
              {"score": 9, "reason": "지어낸 이유", "evidence": "원문에 없는 문장입니다"},
              {"score": 10, "reason": "", "evidence": ""},
              {"score": None, "reason": "", "evidence": ""}]
    out = rerank.apply(items, judged, texts)
    assert [it["id"] for it in out] == ["b", "a", "c", "d"]   # 핵심어 묶음 먼저, 묶음 안에서 점수순, 점수 없음은 끝
    ai = {it["id"]: it["recommendation"]["ai"] for it in out}
    assert ai["a"] == {"score": 4, "baseRank": 1, "reason": "Python 경험이 요건과 맞음", "evidence": "Python 개발 경험"}
    assert ai["b"]["reason"] is None and ai["b"]["evidence"] is None   # 근거가 요약에 없으면 판단 문장도 숨긴다
    assert ai["d"]["baseRank"] == 4
    assert "ai" not in items[0]["recommendation"]                    # 입력은 바꾸지 않는다


@pytest.fixture
def queue(monkeypatch):
    monkeypatch.setattr(nl_jobs, "_last_poll", 0.0)
    monkeypatch.setattr(nl_jobs, "_last_rerank_poll", 0.0)
    nl_jobs._queue.clear()
    nl_jobs._results.clear()
    yield
    nl_jobs._queue.clear()
    nl_jobs._results.clear()


def test_old_worker_never_receives_rerank_jobs(queue):
    assert nl_jobs.next_job(0) is None                       # 종류를 알리지 않는 이전 작업자
    assert nl_jobs.worker_alive() and not nl_jobs.worker_alive("rerank")
    assert nl_jobs.ask_rerank("s", ["p"], 0.1) is None        # 재순위 작업자가 없으면 바로 포기한다
    assert not nl_jobs._queue
    nl_jobs.next_job(0, ("parse", "rerank"))
    assert nl_jobs.worker_alive("rerank")
    with nl_jobs._lock:
        nl_jobs._queue.append({"id": "9", "kind": "rerank", "seeker": "s", "postings": ["p"], "at": 0})
        nl_jobs._queue.append({"id": "10", "kind": "parse", "text": "부산", "at": 0})
    assert nl_jobs.next_job(0)["id"] == "10"                 # 이전 작업자는 재순위 일감을 건너뛰고 문장 해석만 받는다
    assert nl_jobs.next_job(0, ("parse", "rerank"))["id"] == "9"


@pytest.fixture
def client(queue, tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    for sid, title, org in [("1", "간호사 채용", "가병원"), ("2", "병동 간호사", "나병원"), ("3", "원무 행정", "다의원"),
                            ("4", "취업상담사", "라센터")]:
        db.upsert(con=con, source="rallit", source_id=sid, title=title, org=org, url=f"https://x/{sid}", due="2099-10-30")
    con.commit()
    engine = recommend.Recommender(con, list_job_postings(con, since=date.today()), None, facts={})
    monkeypatch.setattr(main, "_recommend", lambda c, p, limit: (engine, engine.recommend(c, p, limit)))
    monkeypatch.setattr(main, "RERANK_WAIT_SEC", 3.0)
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", worker_auth.digest(TOKEN))
    return TestClient(main.app)


BODY = {"conditions": {}, "profile": {"skills": ["간호"], "experiences": ["병원에서 환자 돌보는 일"]}, "limit": 3}


def test_rerank_without_token_returns_base_order(client, monkeypatch):
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", "")
    base = client.post("/api/v1/job-postings/recommendations", json=BODY).json()
    body = client.post("/api/v1/job-postings/recommendations/rerank", json=BODY).json()
    assert body["rerank"] == {"source": "none", "fallbackReason": "model_not_configured"}
    assert [it["id"] for it in body["items"]] == [it["id"] for it in base["items"]]
    assert body["total"] == body["counts"]["returned"] == 3


def test_rerank_worker_offline_falls_back_immediately(client):
    client.get("/api/v1/nl-worker/next?wait=0", headers=HEADERS)   # 문장 해석만 하는 이전 작업자
    started = time.monotonic()
    body = client.post("/api/v1/job-postings/recommendations/rerank", json=BODY).json()
    assert body["rerank"] == {"source": "none", "fallbackReason": "worker_offline"}
    assert time.monotonic() - started < 1


def _serve_once(client, answer):
    def worker():
        job = client.get("/api/v1/nl-worker/next?wait=5&kinds=parse,rerank", headers=HEADERS).json()
        assert job["kind"] == "rerank" and job["seeker"].startswith("[구직자]") and len(job["postings"]) == 4
        assert all(p.startswith("[공고]") for p in job["postings"]) and "text" not in job
        client.post(f"/api/v1/nl-worker/results/{job['id']}", headers=HEADERS, json=answer(job))
    client.get("/api/v1/nl-worker/next?wait=0&kinds=parse,rerank", headers=HEADERS)   # 재순위 작업자가 살아 있음
    t = threading.Thread(target=worker)
    t.start()
    return t


def test_rerank_uses_model_scores(client):
    base = client.post("/api/v1/job-postings/recommendations", json={**BODY, "limit": 30}).json()["items"]
    favorite = base[-1]["id"]

    def answer(job):
        return {"scores": [{"score": 10 if i == len(job["postings"]) - 1 else 2, "reason": "", "evidence": ""}
                           for i in range(len(job["postings"]))]}
    t = _serve_once(client, answer)
    body = client.post("/api/v1/job-postings/recommendations/rerank", json=BODY).json()
    t.join()
    assert body["rerank"]["source"] == "model" and body["rerank"]["candidates"] == 4
    assert body["items"][0]["id"] == favorite                       # 기존 마지막 공고가 맨 앞으로
    assert body["items"][0]["recommendation"]["ai"]["baseRank"] == 4
    assert len(body["items"]) == 3


def test_rerank_invalid_answer_falls_back_without_waiting(client):
    t = _serve_once(client, lambda job: {"scores": []})               # 작업자가 처리에 실패하면 빈 결과를 바로 보낸다
    started = time.monotonic()
    body = client.post("/api/v1/job-postings/recommendations/rerank", json=BODY).json()
    t.join()
    assert body["rerank"] == {"source": "none", "fallbackReason": "model_timeout_or_invalid"}
    assert time.monotonic() - started < 2
