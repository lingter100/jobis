"""맞춤 공고 추천: 조건 거르기(확인된 위반만 제외)·관련도 순위·추천 이유. 합성 공고·분석 결과로 검증한다."""
import json

import pytest

from app import recommend
from collector import analysis, db


def fact(value):
    return {"value": value, "state": "known", "evidence_ids": ["e1"]}


def label(location=None, requirements=(), preferred=(), career=None):
    job = {"location": fact(location) if location else {"value": None, "state": "not_stated", "evidence_ids": []},
           "career_level": fact(career) if career else {"value": None, "state": "not_stated", "evidence_ids": []},
           "requirements": [fact(r) for r in requirements], "preferred": [fact(p) for p in preferred]}
    return {"schema_version": "posting-extract.v3", "jobs": [job], "evidence": []}


POSTINGS = [  # (source_id, 제목, 회사, 분석 결과)
    ("1", "백엔드 개발자", "가사", label("서울 강남구 테헤란로", ["Python 기반 서버 개발 경험", "SQL 활용 가능"], ["AWS 운영 경험"])),
    ("2", "프론트엔드 개발자", "나사", label("부산광역시 해운대구", ["React 개발 경험 2년 이상"])),
    ("3", "서버 개발자", "다사", None),                                            # 분석 전 → 근무지 확인 필요
    ("4", "회계 담당자", "라사", label("서울 중구", ["재무제표 작성 경험"])),
    ("5", "데이터 엔지니어", "마사", label("근무지 협의", ["Spark, Python 데이터 처리 경험"])),  # 해석 불가 → 확인 필요
]


@pytest.fixture()
def engine(tmp_path, monkeypatch):
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    con = db.connect()
    for sid, title, org, _ in POSTINGS:
        db.upsert(con, "rallit", sid, title, org, f"https://x/{sid}", posted="2026-10-01", due="2099-10-30")
    con.commit()
    rows = [{"id": int(sid), "status": "ok", "label": lb, "model": "m"} for sid, _, _, lb in POSTINGS if lb]
    labels = tmp_path / "labels.jsonl"
    labels.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text("".join(json.dumps({"id": int(sid), "source": "rallit", "mode": "text",
                                            "meta": {"url": f"https://x/{sid}"}}) + "\n" for sid, *_ in POSTINGS),
                        encoding="utf-8")
    analysis.import_file(con, labels, manifest, "r", log=lambda *_: None)
    from datetime import date

    from app.job_postings import list_job_postings
    items = list_job_postings(con, since=date.today())
    yield recommend.Recommender(con, items, None)
    con.close()


def names(result):
    return [item["recommendation"]["positions"][0]["name"] for item in result["items"]]


def test_regions_of():
    assert recommend.regions_of("서울 강남구 테헤란로") == {"서울"}
    assert recommend.regions_of("경기도 성남시 분당구, 서울 본사") == {"경기", "서울"}
    assert recommend.regions_of("광주광역시 북구") == {"광주"}
    assert recommend.regions_of("경기 광주시 오포읍") == {"경기"}
    assert recommend.regions_of("근무지 협의") == set()


def test_region_filter_excludes_only_confirmed_mismatch(engine):
    result = engine.recommend({"regions": ["서울"]}, {}, 10)
    got = names(result)
    assert "프론트엔드 개발자" not in got                      # 부산으로 확인된 공고만 빠진다
    assert {"서버 개발자", "데이터 엔지니어"} <= set(got)       # 분석 전·해석 불가는 확인 필요로 남는다
    assert result["counts"]["excluded"] == {"region": 1}
    # 기술·경험이 없으면 조건이 모두 확인된 공고가 먼저
    assert set(got[:2]) == {"백엔드 개발자", "회계 담당자"}
    unknown = next(i for i in result["items"] if i["recommendation"]["positions"][0]["name"] == "서버 개발자")
    assert unknown["recommendation"]["needsConfirmation"] == ["근무 지역"]
    assert unknown["recommendation"]["positions"][0]["analyzed"] is False


def test_skills_rank_and_explain(engine):
    result = engine.recommend({}, {"skills": ["Python", "AWS"], "experiences": ["Django로 API 서버를 만들었다"]}, 3)
    assert result["personalized"] is True
    top = result["items"][0]["recommendation"]
    assert top["positions"][0]["name"] == "백엔드 개발자"
    assert top["matchedSkills"] == ["Python", "AWS"]
    evidence = top["positions"][0]["matchedSkills"]
    assert evidence[0] == {"skill": "Python", "evidence": "Python 기반 서버 개발 경험", "kind": "requirement"}
    assert evidence[1]["kind"] == "preferred"
    assert "회계 담당자" not in names(result)[:2]


def test_category_and_company_type_are_and(engine):
    result = engine.recommend({"categories": ["경영·사무"], "regions": ["서울"]}, {}, 10)
    assert names(result) == ["회계 담당자"]
    assert result["items"][0]["recommendation"]["matchedConditions"] == ["희망 직무", "근무 지역"]
    assert engine.recommend({"categories": ["디자인"]}, {}, 10)["items"] == []


def test_route_validates_and_answers(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(main, "DB_PATH", path)
    monkeypatch.setattr(main, "_list_cache", {})
    con = db.connect()
    db.upsert(con, "rallit", "1", "백엔드 개발자", "가사", "https://x/1", posted="2026-10-01", due="2099-10-30")
    con.commit()
    from collector import dedup
    dedup.build(con)
    con.close()
    # 분석 표가 없으면 중앙을 읽는다. 시험에서는 접속하지 않고 빈 결과(모두 확인 필요)로 둔다.
    monkeypatch.setattr(recommend, "_central_facts", lambda con, ids: ({}, 0))
    client = TestClient(main.app)
    body = client.post("/api/v1/job-postings/recommendations",
                       json={"conditions": {"regions": ["서울"]}, "profile": {"skills": ["Python"]}}).json()
    assert body["total"] == 1 and "검수 전" in body["notice"]
    assert body["items"][0]["recommendation"]["needsConfirmation"] == ["근무 지역"]
    assert client.post("/api/v1/job-postings/recommendations",
                       json={"conditions": {"regions": ["화성"]}}).status_code == 422
    assert client.post("/api/v1/job-postings/recommendations", json={"userId": 1}).status_code == 422


def test_central_facts_reads_needed_columns_and_checks_url(tmp_path, monkeypatch):
    from contextlib import contextmanager

    from app.ai import central_analysis
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "rallit", "1", "백엔드", "가사", "https://x/1", due="2099-10-30")
    db.upsert(con, "rallit", "2", "프론트", "나사", "https://x/2", due="2099-10-30")
    con.commit()
    loc = json.dumps([fact("서울 강남구"), fact("경기 성남시")], ensure_ascii=False)
    rows = [  # MySQL JSON_EXTRACT 결과는 JSON 문자열이다
        {"source": "rallit", "source_id": "1", "url": "https://x/1", "input_url": "https://x/1", "c0": loc,
         "c1": json.dumps([fact("신입"), None], ensure_ascii=False),
         "c2": json.dumps([[fact("Python 경험")], []], ensure_ascii=False), "c3": None},
        {"source": "rallit", "source_id": "2", "url": "https://x/2", "input_url": "https://old/2", "c0": loc,
         "c1": None, "c2": None, "c3": None},   # 분석 뒤 주소가 바뀐 결과는 쓰지 않는다
    ]
    seen = {}

    class Cursor:
        def execute(self, sql, params):
            seen["sql"], seen["params"] = sql, params

        def fetchall(self):
            return rows

    @contextmanager
    def snapshot():
        yield Cursor()
    monkeypatch.setattr(central_analysis, "_snapshot", snapshot)
    got, failed = recommend._central_facts(con, [1, 2])
    assert failed == 0
    assert set(got) == {1}
    assert got[1]["regions"] == ["경기", "서울"] and got[1]["careers"] == ["신입"]
    assert got[1]["requirements"] == ["Python 경험"] and got[1]["preferred"] == []
    assert "JSON_EXTRACT" in seen["sql"] and "(p.source, p.source_id) IN" in seen["sql"]
    assert seen["params"] == ("rallit", "1", "rallit", "2")


def test_career_level_excludes_confirmed_mismatch(tmp_path, monkeypatch):
    from datetime import date

    from app.job_postings import list_job_postings
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    for sid in ("1", "2", "3"):
        db.upsert(con, "rallit", sid, f"신입 개발자 {sid}", f"회사{sid}", f"https://x/{sid}", due="2099-10-30")
    con.commit()
    items = list_job_postings(con, since=date.today())
    facts = {1: recommend.compact(label(career="경력")), 2: recommend.compact(label(career="신입·경력")), 3: None}
    engine = recommend.Recommender(con, items, None, facts={k: v for k, v in facts.items() if v})
    result = engine.recommend({"employmentTypes": ["신입"]}, {}, 10)
    got = {item["recommendation"]["positions"][0]["name"] for item in result["items"]}
    assert got == {"신입 개발자 2", "신입 개발자 3"}       # 경력으로 확인된 직무만 빠진다
    assert result["counts"]["excluded"] == {"careerLevel": 1}
    assert len(engine.recommend({"employmentTypes": ["신입", "경력"]}, {}, 10)["items"]) == 3


def test_central_failure_is_reported_without_details(tmp_path, monkeypatch):
    from app.ai import central_analysis
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "rallit", "1", "백엔드", "가사", "https://x/1", due="2099-10-30")
    con.commit()

    def broken():
        raise central_analysis.AnalysisUnavailable("ANALYSIS_SOURCE_UNAVAILABLE")
    monkeypatch.setattr(central_analysis, "_snapshot", broken)
    facts, source = recommend.load_facts(con, [1])
    assert facts == {} and source == "unavailable:ANALYSIS_SOURCE_UNAVAILABLE"


def test_guessed_category_uses_requirements(tmp_path, monkeypatch):
    from datetime import date

    from app.job_postings import list_job_postings
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "rallit", "1", "신입사원 모집", "가사", "https://x/1", due="2099-10-30")
    con.commit()
    items = list_job_postings(con, since=date.today())
    assert items[0]["positions"][0]["categoryGuessed"] is True
    facts = {1: recommend.compact(label(requirements=["간호사 면허 소지자", "병동 근무 경험"]))}
    engine = recommend.Recommender(con, items, None, facts=facts)
    result = engine.recommend({"categories": ["전문·특수직"]}, {}, 10)
    assert result["total"] == 1 and result["counts"]["recategorized"] == 1
    assert result["items"][0]["recommendation"]["positions"][0]["category"] == "전문·특수직"
    assert engine.recommend({"categories": ["경영·사무"]}, {}, 10)["total"] == 0


def test_list_uses_categories_fixed_by_recommender(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(main, "DB_PATH", path)
    monkeypatch.setattr(main, "_list_cache", {})
    monkeypatch.setattr(main, "_category_overrides", {})
    monkeypatch.setattr(main, "SYNC_REFRESH", True)
    con = db.connect()
    db.upsert(con, "rallit", "1", "신입사원 모집", "가사", "https://x/1", posted="2026-10-01", due="2099-10-30")
    con.commit()
    labels = tmp_path / "labels.jsonl"
    labels.write_text(json.dumps({"id": 1, "status": "ok", "model": "m",
                                  "label": label(requirements=["간호사 면허 소지자", "병동 근무 경험"])},
                                 ensure_ascii=False) + "\n", encoding="utf-8")
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text(json.dumps({"id": 1, "source": "rallit", "mode": "text", "meta": {"url": "https://x/1"}}) + "\n",
                        encoding="utf-8")
    analysis.import_file(con, labels, manifest, "r", log=lambda *_: None)
    from collector import dedup
    dedup.build(con)
    con.close()
    client = TestClient(main.app)

    def category():
        items = client.get("/api/v1/job-postings").json()["items"]
        return items[0]["positions"][0]["category"]
    assert category() == "경영·사무"                         # 단서가 없어 기본값
    body = client.post("/api/v1/job-postings/recommendations", json={"conditions": {"categories": ["전문·특수직"]}}).json()
    assert body["total"] == 1 and body["counts"]["recategorized"] == 1
    assert category() == "전문·특수직"                       # 목록도 추천과 같은 분야


CLOSED = {"applicationResolution": {"version": 2, "status": "closed", "checkedAt": 1.0}}
AVAILABILITY_POSTINGS = [  # (source_id, 제목, 회사, 마감일, 원본 데이터)
    ("1", "백엔드 개발자", "가사", "2099-10-30", CLOSED),                # 하나뿐인 직무가 마감 확인 → 공고째 빠진다
    ("2", "프론트엔드 개발자", "나사", "2099-10-30", None),              # 같은 회사 묶음의 열린 직무
    ("3", "데이터 분석가", "나사", "2099-10-30", CLOSED),                # 같은 묶음의 마감 확인된 직무
    ("4", "서버 개발자", "다사", "2099-10-30", {"period": "2099.10.01 09:00~2099.10.30 17:00"}),  # 17:00 마감
    ("5", "회계 담당자", "라사", "2099-10-30", None),                    # 날짜만 → 그날 끝까지
    ("6", "디자이너", "마사", None, None),                               # 상시·수시
]


@pytest.fixture()
def availability(tmp_path, monkeypatch):
    from datetime import date

    from app.job_postings import list_job_postings
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    for sid, title, org, due, raw in AVAILABILITY_POSTINGS:
        db.upsert(con, "rallit", sid, title, org, f"https://x/{sid}", posted="2099-10-01", due=due, raw=raw)
    con.commit()
    items = list_job_postings(con, since=date.today())
    yield items, recommend.Recommender(con, items, None, facts={})
    con.close()


def recommended(result):
    return {pos["name"] for item in result["items"] for pos in item["recommendation"]["positions"]}


def test_closed_positions_are_not_recommended_but_stay_in_list(availability):
    from datetime import datetime
    items, engine = availability
    result = engine.recommend({}, {}, 10, now=datetime.fromisoformat("2099-10-30T12:00:00+09:00"))
    assert recommended(result) == {"프론트엔드 개발자", "서버 개발자", "회계 담당자", "디자이너"}
    assert "가사" not in {item["companyName"] for item in result["items"]}      # 모든 직무가 마감 확인된 공고
    bundle = next(item for item in result["items"] if item["companyName"] == "나사")
    assert [pos["name"] for pos in bundle["recommendation"]["positions"]] == ["프론트엔드 개발자"]
    assert result["counts"]["excluded"] == {"applicationClosed": 2}
    assert result["counts"]["positions"] == 6 and result["counts"]["passed"] == 4
    # 목록은 그대로다: 마감 확인된 공고·직무도 표시 값과 함께 남는다
    assert {item["companyName"] for item in items} == {"가사", "나사", "다사", "라사", "마사"}
    assert sorted(pos["applicationClosed"] for pos in bundle["positions"]) == [False, True]


def test_past_deadline_time_is_excluded_at_request_time(availability):
    from datetime import UTC, datetime
    _, engine = availability

    def at(text):
        return recommended(engine.recommend({}, {}, 10, now=datetime.fromisoformat(text)))

    assert "서버 개발자" in at("2099-10-30T17:00:00+09:00")                    # 마감 시각까지는 남는다
    after = engine.recommend({}, {}, 10, now=datetime.fromisoformat("2099-10-30T17:00:01+09:00"))
    assert recommended(after) == {"프론트엔드 개발자", "회계 담당자", "디자이너"}
    assert after["counts"]["excluded"] == {"applicationClosed": 2, "deadlinePassed": 1}
    # 기준 시각의 시간대가 달라도 같은 순간이면 같다 (08:00:01Z = 17:00:01+09:00)
    utc = datetime(2099, 10, 30, 8, 0, 1, tzinfo=UTC)
    assert recommended(engine.recommend({}, {}, 10, now=utc)) == recommended(after)
    # 날짜만 있는 마감은 그날 끝까지 유효하고, 다음 날이 되면 빠진다. 상시·수시는 시각으로 빼지 않는다
    assert "회계 담당자" in at("2099-10-30T23:59:59+09:00")
    assert at("2099-10-31T00:00:00+09:00") == {"디자이너"}
    assert at("2199-01-01T00:00:00+09:00") == {"디자이너"}
