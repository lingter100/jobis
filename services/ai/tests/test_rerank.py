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
    monkeypatch.setattr(nl_jobs, "_last_poll", {})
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
    # 화면 후보를 받는 순위·설명 경로도 수집 DB 대신 같은 시험용 색인을 쓴다(수집 DB가 없는 CI에서 503이 되지 않게)
    monkeypatch.setattr(main, "_engine", lambda: engine)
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


def test_worker_takes_queued_jobs_together(queue):
    """작업자가 묶음 크기를 알리면 쌓인 일감을 한 번에 받는다(EXP-0174). 알리지 않으면 이전처럼 하나만 받는다."""
    with nl_jobs._lock:
        for n in range(5):
            nl_jobs._queue.append({"id": str(n), "kind": "rerank", "seeker": "s", "postings": ["p"], "at": 0})
        nl_jobs._queue.append({"id": "p1", "kind": "parse", "text": "부산", "at": 0})
    assert [j["id"] for j in nl_jobs.next_jobs(0, ("parse", "rerank"), 4)] == ["0", "1", "2", "3"]
    assert nl_jobs.next_job(0, ("parse", "rerank"))["id"] == "4"
    assert [j["id"] for j in nl_jobs.next_jobs(0, ("parse", "rerank"), 4)] == ["p1"]
    assert nl_jobs.next_jobs(0, ("parse", "rerank"), 4) == []


def test_worker_next_returns_batch_only_when_asked(queue, monkeypatch):
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", worker_auth.digest(TOKEN))
    client = TestClient(main.app)
    with nl_jobs._lock:
        for n in range(3):
            nl_jobs._queue.append({"id": str(n), "kind": "rerank", "seeker": "s", "postings": ["p"], "at": 0})
    one = client.get("/api/v1/nl-worker/next?wait=0&kinds=parse,rerank", headers=HEADERS).json()
    assert one["id"] == "0" and "jobs" not in one                       # 이전 작업자와 같은 응답
    many = client.get("/api/v1/nl-worker/next?wait=0&kinds=parse,rerank&batch=8", headers=HEADERS).json()
    assert [j["id"] for j in many["jobs"]] == ["1", "2"]
    assert client.get("/api/v1/nl-worker/next?wait=0&kinds=parse,rerank&batch=8", headers=HEADERS).status_code == 204
    assert client.get("/api/v1/nl-worker/next?wait=0&batch=17", headers=HEADERS).status_code == 422


class _FakeModel:
    def __init__(self, fail_batch=False):
        self.calls, self.fail_batch = [], fail_batch

    def rerank_many(self, requests):
        self.calls.append(("rerank_many", len(requests), [explain for _, _, explain in requests]))
        if self.fail_batch:
            raise RuntimeError("batch")
        return [[{"score": len(seeker), "reason": "", "evidence": ""} for _ in postings] for seeker, postings, _ in requests]

    def rerank(self, seeker, postings, explain=None):
        self.calls.append(("rerank", 1))
        if seeker == "bad":
            raise RuntimeError("one")
        return [{"score": len(seeker), "reason": "", "evidence": ""} for _ in postings]

    def parse_many(self, texts, allowed=None):
        self.calls.append(("parse_many", len(texts)))
        return [{"conditions": {}, "profile": {"skills": [t]}} for t in texts]

    def explain_many(self, requests):
        self.calls.append(("explain_many", len(requests)))
        return [[{"score": 7, "reason": "이유", "evidence": p} for p in postings] for _, postings, _ in requests]


def test_worker_handles_batch_in_one_model_call_and_falls_back_per_job():
    from scripts import nl_query_worker as worker

    jobs = [{"id": "5", "kind": "explain", "seeker": "a", "postings": ["p"]},
            {"id": "1", "kind": "rerank", "seeker": "a", "postings": ["p", "q"], "explain": 0},
            {"id": "2", "kind": "parse", "text": "부산", "allowed": {}},
            {"id": "3", "kind": "rerank", "seeker": "bad", "postings": ["p"]},
            {"id": "4", "text": "서울"}]                                   # kind 없는 이전 서버 일감은 문장 해석
    model = _FakeModel()
    done = list(worker.handle(model, jobs))
    out = dict(done)
    # 종류별로 모델을 한 번씩만 부르고, 사용자가 기다리는 해석·순위를 설명보다 먼저 내놓는다
    assert model.calls == [("parse_many", 2), ("rerank_many", 2, [0, None]), ("explain_many", 1)]
    assert [job_id for job_id, _ in done] == ["2", "4", "1", "3", "5"]
    assert [len(out[k]["scores"]) for k in ("1", "3")] == [2, 1]
    assert out["2"]["profile"]["skills"] == ["부산"] and out["4"]["profile"]["skills"] == ["서울"]
    assert out["5"] == {"scores": [{"score": 7, "reason": "이유", "evidence": "p"}]}

    model = _FakeModel(fail_batch=True)
    out = dict(worker.handle(model, [jobs[1], jobs[3]]))
    assert model.calls == [("rerank_many", 2, [0, None]), ("rerank", 1), ("rerank", 1)]
    assert len(out["1"]["scores"]) == 2 and out["3"] == {"scores": []}     # 실패한 요청만 빈 결과(서버가 기존 순위로 답한다)


def test_rerank_over_limit_answers_base_order_without_waiting(client, monkeypatch):
    """동시에 맡긴 요청이 상한을 넘으면 모델을 기다리지 않고 기존 순서로 답한다(EXP-0174 과부하 보호)."""
    monkeypatch.setattr(main, "RERANK_MAX_INFLIGHT", 1)
    assert main._rerank_gate.enter(1)                                  # 다른 요청 하나가 이미 모델을 기다리는 중
    try:
        started = time.monotonic()
        body = client.post("/api/v1/job-postings/recommendations/rerank", json=BODY).json()
        assert body["rerank"] == {"source": "none", "fallbackReason": "busy"}
        assert time.monotonic() - started < 2 and not nl_jobs._queue  # 대기열에 넣지도 않는다
        assert body["items"] and "ai" not in body["items"][0]["recommendation"]
    finally:
        main._rerank_gate.leave()
    assert main._rerank_gate.count == 0
    t = _serve_once(client, lambda job: {"scores": [{"score": 5, "reason": "", "evidence": ""} for _ in job["postings"]]})
    body = client.post("/api/v1/job-postings/recommendations/rerank", json=BODY).json()
    t.join()
    assert body["rerank"]["source"] == "model" and main._rerank_gate.count == 0   # 자리가 나면 다시 모델을 쓴다


def test_queue_gives_ranking_jobs_before_explanations(queue):
    """순위는 사용자가 기다리고 설명은 뒤에 채워도 된다. 늦게 들어온 순위 일감을 먼저 준다(EXP-0176)."""
    with nl_jobs._lock:
        nl_jobs._queue.append({"id": "e1", "kind": "explain", "seeker": "s", "postings": ["p"], "at": 0})
        nl_jobs._queue.append({"id": "e2", "kind": "explain", "seeker": "s", "postings": ["p"], "at": 0})
        nl_jobs._queue.append({"id": "r1", "kind": "rerank", "seeker": "s", "postings": ["p"], "explain": 0, "at": 0})
        nl_jobs._queue.append({"id": "p1", "kind": "parse", "text": "부산", "at": 0})
    kinds = ("parse", "rerank", "explain")
    assert [j["id"] for j in nl_jobs.next_jobs(0, kinds, 3)] == ["r1", "p1", "e1"]
    assert [j["id"] for j in nl_jobs.next_jobs(0, ("parse", "rerank"), 3)] == []      # 설명을 모르는 작업자에게는 주지 않는다
    assert nl_jobs.worker_alive("explain") and nl_jobs.ask_explain("s", ["p"], 0.05) is None   # 늦으면 포기하고 지운다
    assert [j["id"] for j in nl_jobs.next_jobs(0, kinds, 3)] == ["e2"]


def test_rerank_explain_returns_verified_reasons_only(client, monkeypatch):
    """순위가 나온 뒤 화면의 공고를 보내면 근거가 요약에 그대로 있는 공고의 판단·근거만 돌려준다."""
    base = client.post("/api/v1/job-postings/recommendations", json={**BODY, "limit": 30}).json()["items"]
    request = {"profile": BODY["profile"], "candidates": base}
    body = client.post("/api/v1/job-postings/recommendations/rerank-explain", json=request).json()
    assert body == {"items": [], "explain": {"source": "none", "fallbackReason": "worker_offline"}}

    def worker():
        job = client.get("/api/v1/nl-worker/next?wait=5&kinds=parse,rerank,explain", headers=HEADERS).json()
        assert job["kind"] == "explain" and "explain" not in job and len(job["postings"]) == len(base)
        scores = [{"score": 8, "reason": "맞는 이유", "evidence": job["postings"][0].split("\n")[2]}]
        scores += [{"score": 3, "reason": "지어낸 이유", "evidence": "요약에 없는 문장입니다"} for _ in job["postings"][1:]]
        client.post(f"/api/v1/nl-worker/results/{job['id']}", headers=HEADERS, json={"scores": scores})

    client.get("/api/v1/nl-worker/next?wait=0&kinds=parse,rerank,explain", headers=HEADERS)
    t = threading.Thread(target=worker)
    t.start()
    body = client.post("/api/v1/job-postings/recommendations/rerank-explain", json=request).json()
    t.join()
    assert body["explain"] == {"source": "model", "candidates": len(base)}
    assert [it["id"] for it in body["items"]] == [base[0]["id"]] and body["items"][0]["reason"] == "맞는 이유"
    assert main._explain_gate.count == 0


def test_worker_reads_score_from_truncated_output_and_picks_top_candidates():
    from scripts import nl_query_worker as worker

    assert worker.score_only('{"score":7,"reason":"') == 7
    assert worker.score_only('{"score":10,"rea') == 10
    assert worker.score_only('{"score":1') is None            # 10이 될 수 있는 잘린 출력은 점수로 읽지 않는다
    assert worker.score_only('{"score":0}') == 0
    assert worker.score_only('{"score":11,"reason":"') is None
    assert worker.score_only("") is None
    # 요청 둘(후보 4개, 3개). 요청마다 상위 2개만, 동점은 앞 순서, 점수 없는 후보는 뺀다
    scores = [5, 9, 9, None, 3, None, 8]
    assert worker.explain_targets(scores, [4, 3], 2) == [1, 2, 4, 6]
    assert worker.explain_targets(scores, [4, 3], 0) == []
    assert worker.explain_targets(scores, [4, 3], 10) == [0, 1, 2, 4, 6]


def test_rerank_scores_uses_candidates_from_the_screen_without_recomputing(client, monkeypatch):
    """화면이 받은 후보를 보내면 추천을 다시 계산하지 않고 순서와 판정만 돌려준다(EXP-0176)."""
    base = client.post("/api/v1/job-postings/recommendations", json={**BODY, "limit": 30}).json()["items"]
    favorite = base[-1]["id"]
    monkeypatch.setattr(main, "_recommend", lambda *a, **k: pytest.fail("추천을 다시 계산하면 안 된다"))

    def answer(job):
        return {"scores": [{"score": 10 if favorite and i == len(job["postings"]) - 1 else 1, "reason": "", "evidence": ""}
                           for i in range(len(job["postings"]))]}

    asked = []
    t = _serve_once(client, lambda job: (asked.append(job.get("explain")), answer(job))[1])
    body = client.post("/api/v1/job-postings/recommendations/rerank-scores",
                       json={"conditions": BODY["conditions"], "profile": BODY["profile"],
                             "candidates": base + [base[0]]}).json()        # 같은 공고를 두 번 보내도 한 번만 센다
    t.join()
    assert body["rerank"]["source"] == "model" and body["rerank"]["candidates"] == len(base)
    assert body["items"][0]["id"] == favorite and len(body["items"]) == len(base)
    assert body["items"][0]["ai"]["score"] == 10 and body["items"][0]["ai"]["baseRank"] == len(base)
    assert set(body["items"][0]) == {"id", "ai"}                           # 공고 내용은 다시 보내지 않는다
    assert asked == [0]                                                    # 작업자에게 점수만 요청한다


def test_rerank_scores_falls_back_and_rejects_bad_candidates(client, monkeypatch):
    base = client.post("/api/v1/job-postings/recommendations", json={**BODY, "limit": 30}).json()["items"]
    body = client.post("/api/v1/job-postings/recommendations/rerank-scores",
                       json={"profile": BODY["profile"], "candidates": base}).json()
    assert body == {"items": [], "rerank": {"source": "none", "fallbackReason": "worker_offline"}, "notice": body["notice"]}
    # 화면 값은 믿지 않는다: 모양이 틀린 직무·행 번호는 버리고, 너무 많은 후보는 거절한다
    odd = {"id": "x", "title": "제목", "positions": [{"id": 3, "employmentTypes": ["신입", 7]}],
           "recommendation": {"positions": [{"rowId": "1", "name": 5}, "글자"], "keywordMatched": "yes"}}
    item = main._candidate_item(main.RerankCandidate(**odd))
    assert item["positions"] == [{"id": None, "employmentTypes": ["신입"]}]
    assert item["recommendation"] == {"positions": [{"id": None, "rowId": None, "name": None, "category": None,
                                                     "location": None}], "keywordMatched": False}
    assert rerank.posting_text(item, lambda row: None).startswith("[공고]")
    bad = {"candidates": [{"id": "x", "positions": ["글자"]}]}
    assert client.post("/api/v1/job-postings/recommendations/rerank-scores", json=bad).status_code == 422
    many = [{"id": str(n)} for n in range(rerank.CANDIDATES + 1)]
    assert client.post("/api/v1/job-postings/recommendations/rerank-scores", json={"candidates": many}).status_code == 422


def test_recommend_reuses_checked_index_and_spaces_list_rebuilds(client, monkeypatch):
    """요청마다 DB 상태를 다시 세지 않고, 목록 재계산은 간격을 둔다(EXP-0178)."""
    first = client.post("/api/v1/job-postings/recommendations", json=BODY)
    assert first.status_code == 200 and first.headers["content-type"].startswith("application/json")
    monkeypatch.setattr(main, "_signature", lambda con: pytest.fail("확인 간격 안에는 DB 상태를 다시 세지 않는다"))
    assert client.post("/api/v1/job-postings/recommendations", json=BODY).json()["items"] == first.json()["items"]

    started = []

    class Thread:
        def __init__(self, target, daemon):
            started.append(target)

        def start(self):
            pass

    monkeypatch.setattr(main.threading, "Thread", Thread)
    main._refreshed_at.clear()
    main._refresh_later(None, None)
    main._refreshing.clear()                 # 첫 재계산이 끝난 상황
    main._refresh_later(None, None)          # 바로 또 바뀌어도 간격 안에는 다시 계산하지 않는다
    assert len(started) == 1
    monkeypatch.setattr(main, "REFRESH_MIN_GAP_SEC", 0.0)
    main._refresh_later(None, None)
    assert len(started) == 2
    main._refreshing.clear()
    main._refreshed_at.clear()


def test_float_scores_from_small_reranker_order_candidates():
    """증류한 작은 리랭커는 0~10 실수 점수를 준다. 범위 안의 수만 받고 그 값으로 정렬한다(EXP-0178)."""
    judged = rerank.clean({"scores": [{"score": 7.314}, {"score": 7.9}, {"score": 7}, {"score": 10.5}, {"score": True}]}, 5)
    assert judged is None                                                  # 점수 있는 후보가 80% 미만
    judged = rerank.clean({"scores": [{"score": 7.314}, {"score": 7.9}, {"score": 7}, {"score": 0.0}, {"score": 10}]}, 5)
    assert [o["score"] for o in judged] == [7.31, 7.9, 7, 0.0, 10]
    items = [_item(f"p{n}", f"제목{n}") for n in range(5)]
    ranked = rerank.apply(items, judged, ["요약"] * 5)
    assert [it["id"] for it in ranked] == ["p4", "p1", "p0", "p2", "p3"]
    assert ranked[1]["recommendation"]["ai"]["score"] == 7.9


def test_rerank_explain_sends_scores_shown_on_screen(client):
    """화면에 보이는 점수를 설명 일감에 함께 보내 문장이 점수와 어긋나지 않게 한다(EXP-0178)."""
    base = client.post("/api/v1/job-postings/recommendations", json={**BODY, "limit": 30}).json()["items"]
    shown = [{**item, "recommendation": {**item["recommendation"], "ai": {"score": score}}}
             for item, score in zip(base, [8.42, 3, "9", 11])]
    got = []

    def worker():
        job = client.get("/api/v1/nl-worker/next?wait=5&kinds=parse,explain", headers=HEADERS).json()
        got.append(job.get("scores"))
        client.post(f"/api/v1/nl-worker/results/{job['id']}", headers=HEADERS,
                    json={"scores": [{"score": 1, "reason": "", "evidence": ""} for _ in job["postings"]]})

    client.get("/api/v1/nl-worker/next?wait=0&kinds=parse,explain", headers=HEADERS)
    t = threading.Thread(target=worker)
    t.start()
    client.post("/api/v1/job-postings/recommendations/rerank-explain", json={"profile": BODY["profile"], "candidates": shown})
    t.join()
    assert got == [[8.42, 3, None, None]]                                  # 수가 아니거나 범위를 벗어난 점수는 보내지 않는다


def test_worker_ranks_with_small_reranker_and_explains_with_given_score():
    """작은 리랭커가 있으면 점수는 그 모델이 매기고, 8B는 그 점수를 받아 판단·근거만 쓴다(EXP-0178)."""
    from scripts import nl_query_worker as worker

    class Out:
        def __init__(self, text):
            self.outputs = [type("O", (), {"text": text})()]

    asked = []

    class Llm:
        def chat(self, prompts, params, use_tqdm=False):
            asked.append([p[1]["content"] for p in prompts])
            return [Out('{"score":5,"reason":"이유","evidence":"근거"}') for _ in prompts]

    class Small:
        def score(self, pairs):
            return [float(len(posting)) for _, posting in pairs]

    model = worker.Model.__new__(worker.Model)
    model.llm, model.reranker, model.explain_top = Llm(), Small(), 10
    model._llm_lock, model._score_params, model._rerank_params = threading.Lock(), None, None
    scored = model.rerank_many([("구직자", ["a", "bbb", "cc"], 0)])
    assert [s["score"] for s in scored[0]] == [1.0, 3.0, 2.0] and asked == []      # 점수만: 8B를 부르지 않는다
    scored = model.rerank_many([("구직자", ["a", "bbb", "cc"], 1)])
    assert scored[0][1] == {"score": 3.0, "reason": "이유", "evidence": "근거"}     # 순위는 리랭커 점수 그대로
    assert len(asked) == 1 and asked[0][0].endswith("[판정 점수] 3점. score에는 3을 적고, 이 점수에 맞는 reason과 evidence를 쓴다.")
    written = model.explain_many([("구직자", ["a", "b"], [7.6, None])])
    assert asked[1][0].endswith("score에는 8을 적고, 이 점수에 맞는 reason과 evidence를 쓴다.") and asked[1][1] == "구직자\n\nb"
    assert [w["reason"] for w in written[0]] == ["이유", "이유"]
    assert worker.explain_messages("s", "p")[1]["content"] == "s\n\np"


def test_worker_rounds_float_scores_for_server_that_did_not_ask_for_them():
    """실수 점수를 모르는 이전 서버의 일감에는 반올림한 정수를 보낸다(작업자를 서버보다 먼저 바꿔도 되게, EXP-0178)."""
    from scripts import nl_query_worker as worker

    class Small:
        def rerank_many(self, requests):
            return [[{"score": 7.6, "reason": "", "evidence": ""}, {"score": None, "reason": "", "evidence": ""}] for _ in requests]

    old = {"id": "1", "kind": "rerank", "seeker": "s", "postings": ["p", "q"], "explain": 0}
    out = dict(worker.handle(Small(), [old, {**old, "id": "2", "float": True}]))
    assert [s["score"] for s in out["1"]["scores"]] == [8, None] and [s["score"] for s in out["2"]["scores"]] == [7.6, None]
