"""자연어 추천 질의 해석과 GPU 작업자 대기열 (S15P31B103-331)."""
import threading
import time

import pytest
from fastapi.testclient import TestClient

from app import main, nl_jobs, worker_auth
from app.nl_query import parse


@pytest.mark.parametrize(("text", "conditions", "skills"), [
    ("서울에서 신입으로 AI 개발 쪽, Python이랑 LLM 써 본 경험 살릴 수 있는 곳",
     {"categories": ["IT·인터넷"], "employmentTypes": ["신입"], "companyTypes": [], "regions": ["서울"]},
     ["AI", "Python", "LLM"]),
    ("판교나 분당 스타트업 백엔드 경력 3년 이상, Java Spring 쓰는 회사",
     {"categories": ["IT·인터넷"], "employmentTypes": ["경력"], "companyTypes": ["기타기업"], "regions": ["경기"]},
     ["Java", "Spring", "백엔드"]),
    ("공기업 사무직 정규직 원해요. 회계 자격증 있어요",
     {"categories": ["경영·사무"], "employmentTypes": ["정규직"], "companyTypes": ["공기업"], "regions": []},
     ["회계"]),
    ("재택 가능한 프론트엔드 React TypeScript 개발자 자리",
     {"categories": ["IT·인터넷"], "employmentTypes": [], "companyTypes": [], "regions": ["재택"]},
     ["React", "TypeScript", "프론트엔드"]),
])
def test_rule_parse(text, conditions, skills):
    result = parse(text)
    assert result["conditions"] == conditions
    assert result["profile"]["skills"] == skills
    assert result["profile"]["experiences"] == [text]
    assert result["source"] == "rule"


def test_no_experience_newcomer_is_not_career():
    assert parse("경력 없는 신입도 되는 마케팅")["conditions"]["employmentTypes"] == ["신입"]


def test_clean_keeps_only_allowed_values():
    out = nl_jobs.clean({"conditions": {"regions": ["서울", "화성시", "서울"], "employmentTypes": ["정규직", "알바"],
                                        "categories": ["IT·인터넷", "개발"], "companyTypes": ["대기업"]},
                         "profile": {"skills": ["Python", "", "x" * 101, 3]}})
    assert out["conditions"] == {"categories": ["IT·인터넷"], "employmentTypes": ["정규직"],
                                 "companyTypes": ["대기업"], "regions": ["서울"]}
    assert out["skills"] == ["Python"]
    assert nl_jobs.clean("not json") is None


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(main, "NL_MODEL_WAIT_SEC", 2.0)
    monkeypatch.setattr(nl_jobs, "_last_poll", {})
    nl_jobs._queue.clear()
    nl_jobs._results.clear()
    return TestClient(main.app)


def test_parse_falls_back_to_rule_without_token(client, monkeypatch):
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", "")
    body = client.post("/api/v1/job-postings/recommendations/parse", json={"text": "부산 인턴"}).json()
    assert body["source"] == "rule" and body["fallbackReason"] == "model_not_configured"
    assert body["conditions"]["regions"] == ["부산"]


def test_worker_endpoints_hide_without_valid_token(client, monkeypatch):
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", worker_auth.digest("t" * 43))
    assert client.get("/api/v1/nl-worker/next?wait=0").status_code == 404
    assert client.get("/api/v1/nl-worker/next?wait=0", headers={"x-nl-worker-token": "wrong"}).status_code == 404
    assert client.get("/api/v1/nl-worker/next?wait=0", headers={"x-nl-worker-token": "t" * 43}).status_code == 204


def test_parse_uses_model_when_worker_answers(client, monkeypatch):
    token = "t" * 43
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", worker_auth.digest(token))
    headers = {"x-nl-worker-token": token}
    client.get("/api/v1/nl-worker/next?wait=0", headers=headers)  # 작업자가 살아 있음을 알린다

    def worker():
        job = client.get("/api/v1/nl-worker/next?wait=5", headers=headers).json()
        assert job["text"] == "연봉 높은 데이터 분석가 서울" and "regions" in job["allowed"]
        client.post(f"/api/v1/nl-worker/results/{job['id']}", headers=headers,
                    json={"conditions": {"regions": ["서울"], "categories": ["IT·인터넷"], "employmentTypes": ["없는값"]},
                          "profile": {"skills": ["SQL"]}})

    t = threading.Thread(target=worker)
    t.start()
    body = client.post("/api/v1/job-postings/recommendations/parse", json={"text": "연봉 높은 데이터 분석가 서울"}).json()
    t.join()
    assert body["source"] == "model"
    assert body["conditions"] == {"categories": ["IT·인터넷"], "employmentTypes": [], "companyTypes": [],
                                  "regions": ["서울"]}
    assert body["profile"]["skills"][0] == "SQL"


def test_parse_times_out_to_rule_and_drops_job(client, monkeypatch):
    token = "t" * 43
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", worker_auth.digest(token))
    client.get("/api/v1/nl-worker/next?wait=0", headers={"x-nl-worker-token": token})
    started = time.monotonic()
    body = client.post("/api/v1/job-postings/recommendations/parse", json={"text": "대구 생산직"}).json()
    assert body["source"] == "rule" and body["fallbackReason"] == "model_timeout_or_invalid"
    assert time.monotonic() - started < 4
    assert not nl_jobs._queue  # 아무도 안 가져간 일감은 지운다


def test_regular_employment_condition_is_accepted(client, monkeypatch):
    monkeypatch.setattr(main, "_connect", lambda: (_ for _ in ()).throw(RuntimeError("db")))
    with pytest.raises(RuntimeError):  # 검증(400)을 통과해 DB 연결 단계까지 간다
        client.post("/api/v1/job-postings/recommendations", json={"conditions": {"employmentTypes": ["정규직"]}})


def test_worker_auth_uses_hash_only(monkeypatch):
    token = "x" * 43
    monkeypatch.setenv("SOME_WORKER_TOKEN_SHA256", worker_auth.digest(token).upper())
    expected = worker_auth.configured("SOME_WORKER_TOKEN_SHA256")
    assert worker_auth.check(expected, token)
    assert not worker_auth.check(expected, token + "y")
    assert not worker_auth.check("", token)
    monkeypatch.setenv("SOME_WORKER_TOKEN_SHA256", token)  # 원문을 잘못 넣으면 설정되지 않은 것으로 본다
    assert worker_auth.configured("SOME_WORKER_TOKEN_SHA256") == ""


def test_rule_values_win_and_model_fills_only_empty_fields(client, monkeypatch):
    token = "t" * 43
    monkeypatch.setattr(main, "NL_WORKER_TOKEN_SHA256", worker_auth.digest(token))
    headers = {"x-nl-worker-token": token}
    client.get("/api/v1/nl-worker/next?wait=0", headers=headers)

    def worker():
        job = client.get("/api/v1/nl-worker/next?wait=5", headers=headers).json()
        client.post(f"/api/v1/nl-worker/results/{job['id']}", headers=headers,
                    json={"conditions": {"regions": ["경기"], "categories": ["전문·특수직"], "employmentTypes": ["신입"]},
                          "profile": {"skills": []}})

    t = threading.Thread(target=worker)
    t.start()
    # 규칙은 '서울'을 찾고 분야는 못 찾는다 → 지역은 규칙, 분야·고용형태는 모델
    body = client.post("/api/v1/job-postings/recommendations/parse", json={"text": "서울 병원에서 환자 돌보는 일"}).json()
    t.join()
    assert body["source"] == "model"
    assert body["conditions"] == {"categories": ["전문·특수직"], "employmentTypes": ["신입"], "companyTypes": [],
                                  "regions": ["서울"]}


def test_timed_out_poll_does_not_keep_dead_worker_alive(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(nl_jobs.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(nl_jobs, "_last_poll", {})
    nl_jobs._queue.clear()

    def wait(timeout=None):  # 기다리는 동안 시간이 흐른다(실제 대기 없음)
        clock[0] += timeout or 0
    monkeypatch.setattr(nl_jobs._lock, "wait", wait)
    assert nl_jobs.next_job(20) is None          # 작업자가 20초 기다렸다 빈손으로 돌아감
    assert nl_jobs._last_poll == {"parse": 1000.0}           # 깨어난 시각(1020)이 아니라 요청 시각만 남긴다
    clock[0] = 1000.0 + nl_jobs.WORKER_FRESH_SEC + 1
    assert not nl_jobs.worker_alive()             # 작업자가 다시 오지 않으면 30초 뒤 바로 규칙 해석
