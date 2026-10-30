"""수집 DB 행 → 웹 JobPosting 변환 시험."""
import json
import sqlite3

from app import job_postings as jp
from collector import db


def _row(source="group:samsung", source_id="1", title="2026년 하반기 3급 신입사원 채용 (SW개발)", org="삼성전자",
         url="https://example.com/1", provider="삼성", posted="2026-10-01", due="20261020", raw=None,
         first_seen="2026-10-02T07:00:00", last_seen="2026-10-19T07:00:00"):
    return (1, source, source_id, title, org, url, provider, posted, due, json.dumps(raw or {}), first_seen, last_seen)


def test_group_posting_shape():
    p = jp.to_job_posting(_row())
    assert p["companyName"] == "삼성전자"
    assert p["companyType"] == "대기업"
    assert p["employmentTypes"] == ["신입"]
    assert p["positions"][0]["category"] == "IT·인터넷"
    assert p["positions"][0]["questions"] == []
    assert p["startAt"] == "2026-10-01T00:00:00+09:00"
    assert p["endAt"] == "2026-10-20T23:59:59+09:00"
    assert p["isRolling"] is False
    assert p["tags"] == ["삼성 채용 사이트"]


def test_company_type():
    assert jp.company_type("alio_web", None, {}) == "공기업"
    assert jp.company_type("group:bok", "한국은행", {}) == "공기업"
    assert jp.company_type("work24_gongchae", "중견기업", {}) == "중견기업"
    assert jp.company_type("rallit", None, {}) == "기타기업"


def test_rolling_when_no_due():
    p = jp.to_job_posting(_row(source="rallit", due=None, title="백엔드 개발자 상시 채용"))
    assert p["isRolling"] is True
    assert p["endAt"].startswith(p["startAt"][:10])


def test_intern_and_contract():
    p = jp.to_job_posting(_row(source="alio_web", title="2026년 체험형 청년인턴 및 기간제 근로자 채용"))
    assert "인턴" in p["employmentTypes"] and "계약직" in p["employmentTypes"]


def test_merge_group_keeps_richer_source_and_due():
    rows = [_row(source="alio_web", source_id="9", due=None, title="2026년 신입 채용"),
            _row(source="alio_api", source_id="9", due=None, raw={"recrutSeNm": "신입+경력"}),
            _row(source="work24", source_id="w1", due="20261030", provider="사람인")]
    p, _ = jp.merge_group(rows)
    assert p["id"] == "alio_api-9"
    assert p["employmentTypes"] == ["신입", "경력"]
    assert p["positions"][0]["employmentTypes"] == ["신입", "경력"]
    assert p["isRolling"] is False and p["endAt"].startswith("2026-10-30")
    assert p["tags"] == ["잡알리오", "고용24"]


def test_list_merges_cross_source_duplicates(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "group:samsung", "1", "2026년 하반기 3급 신입사원 채용", "삼성전자", "https://s/1",
              posted="2026-10-01", due="2026-10-20")
    db.upsert(con, "work24", "x", "[삼성전자] 2026년 하반기 3급 신입사원 채용", "삼성전자(주)", "https://w/x",
              posted="2026-10-02", due="2026-10-20", provider="잡코리아")
    con.commit()
    from datetime import date
    items = jp.list_job_postings(con, since=date(2026, 10, 1))
    assert len(items) == 1 and items[0]["id"] == "group:samsung-1"


def test_list_filters_old_postings(tmp_path, monkeypatch):
    from datetime import date
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "rallit", "1", "데이터 엔지니어", "A사", "https://a/1", posted="2026-09-01", due="2026-09-10")
    db.upsert(con, "rallit", "2", "백엔드 개발자", "B사", "https://b/2", posted="2026-10-01", due="2026-10-30")
    con.commit()
    items = jp.list_job_postings(con, since=date(2026, 10, 1))
    assert [p["companyName"] for p in items] == ["B사"]
    assert isinstance(con, sqlite3.Connection)


def test_placeholder_start_and_title_cleanup():
    p = jp.to_job_posting(_row(source="demoday", posted="1970-01-01", due=None, org="주식회사 이너프유",
                               title="[채용] 이너프유 - [이너프유] 퍼포먼스 마케터"))
    assert p["startAt"].startswith("2026-10-02")  # first_seen
    assert "시작일 미표기" in p["tags"]
    assert p["title"] == "[이너프유] 퍼포먼스 마케터"
    assert p["companyName"] == "이너프유"


def test_api_routes(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from app import main

    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(main, "DB_PATH", path)
    monkeypatch.setattr(main, "SYNC_REFRESH", True)
    # 상세 조회는 저장 원문을 읽는다. 외부 원문 갱신은 별도 소비 시험에서 검증한다.
    con = main.details.connect()
    db.upsert(con, "rallit", "1", "백엔드 개발자", "B사", "https://b/1", posted="2026-10-01", due="2099-10-30")
    db.log_run(con, "rallit", db.now(), 1, 1, 0)
    main.details.save(con, 1, "ok", "<p>본문</p>")
    con.commit()
    con.close()
    client = TestClient(main.app)
    first = client.get("/api/v1/job-postings")
    body = first.json()
    # 목록이 그대로면 다시 받을 때 304 (빈 응답)
    assert client.get("/api/v1/job-postings", headers={"If-None-Match": first.headers["etag"]}).status_code == 304
    assert body["total"] == 1 and body["items"][0]["id"] == "rallit-1"
    assert client.get("/api/v1/job-postings/sources").json()["items"][0]["source"] == "rallit"
    one = client.get("/api/v1/job-postings/rallit-1").json()
    assert one["companyName"] == "B사"
    assert one["positions"][0]["content"] == "<p>본문</p>"
    assert one["positions"][0]["imageUrl"] is None
    # 원문 캡처가 있으면 주소를 주고, 그 주소로 이미지를 받는다
    monkeypatch.setattr(main.details, "IMAGE_DIR", tmp_path / "images")
    (tmp_path / "images").mkdir()
    (tmp_path / "images" / "1.jpg").write_bytes(b"fake-jpeg")
    url = client.get("/api/v1/job-postings/rallit-1").json()["positions"][0]["imageUrl"]
    assert url.startswith("/api/v1/posting-images/1.jpg")
    assert client.get(url).content == b"fake-jpeg"
    assert client.get("/api/v1/posting-images/999.jpg").status_code == 404
    assert client.get("/api/v1/posting-images/..%2Fjobs.jpg").status_code in (404, 422)
    assert client.get("/api/v1/job-postings/none").status_code == 404
    # 새 공고만: 오늘 처음 본 공고는 있고, 내일 이후로는 없다
    from datetime import date, timedelta
    today = date.today()
    assert client.get(f"/api/v1/job-postings?newSince={today}").json()["total"] == 1
    assert client.get(f"/api/v1/job-postings?newSince={today + timedelta(days=1)}").json()["total"] == 0
    # 문항 수는 목록에도 보이고, 문항 있는 공고만 받을 수 있다
    assert body["items"][0]["questionCount"] == 0
    assert client.get("/api/v1/job-postings?hasQuestions=true").json()["total"] == 0
    con = db.connect()
    from collector import details as d
    d.connect().close()
    d.save_questions(con, 1, [{"question": "지원 동기를 쓰세요", "maxLength": 500}])
    con.commit()
    con.close()
    listed = client.get("/api/v1/job-postings?hasQuestions=true").json()
    assert listed["total"] == 1 and listed["items"][0]["questionCount"] == 1


def test_category_ignores_english_substrings():
    assert jp.category_of("경력사원 인재풀 등록", {"type": "recruit"}) == "경영·사무"
    assert jp.category_of("UI 디자이너", {}) == "디자인"
    assert jp.category_of("백엔드 개발자", {}) == "IT·인터넷"


def test_category_prefers_last_clue_in_title():
    # 직무명은 실제 직무가 끝에 온다: 앞쪽 소속·도메인 단어보다 뒤쪽 직무 단서를 고른다 (EXP-0041)
    assert jp.category_of("세종 네이버 데이터센터 미화 직원 채용", {}) == "전문·특수직"
    assert jp.category_of("정보보안 IT 솔루션 공공 영업 담당", {}) == "영업·고객상담"
    assert jp.category_of("NH통합 IT센터 구내식당 조리보조원", {}) == "전문·특수직"
    assert jp.category_of("임베디드 펌웨어 개발자", {}) == "IT·인터넷"      # 같은 끝이면 뒤쪽 단서(개발자)
    # 직무명에 단서가 없을 때만 원문 분류 칸을 본다
    assert jp.category_of("신입사원 모집", {"industry": "물류"}) == "무역·유통"
    assert jp.category_of("신입사원 모집", {}) == jp.DEFAULT_CATEGORY


def test_bundle_positions_of_same_company_and_period():
    a = jp.to_job_posting(_row(source="group:hanwha", source_id="1", org="한화오션", provider="한화",
                               title="[한화오션] 2026년 하반기 경력사원 채용 (설계)"))
    b = jp.to_job_posting(_row(source="group:hanwha", source_id="2", org="한화오션", provider="한화",
                               title="[한화오션] 2026년 하반기 경력사원 채용 (생산관리)", url="https://example.com/2"))
    c = jp.to_job_posting(_row(source="group:hanwha", source_id="3", org="한화오션", provider="한화",
                               posted="2026-09-01", due="20261130", title="[한화오션] 별도 기간 공고"))
    out = jp.bundle([a, b, c])
    assert len(out) == 2
    merged = next(p for p in out if len(p["positions"]) == 2)
    assert merged["title"] == "[한화오션] 2026년 하반기 경력사원 채용"
    assert [pos["applyUrl"] for pos in merged["positions"]] == ["https://example.com/1", "https://example.com/2"]


def test_bundle_keeps_employment_types_per_position():
    """신입 직무와 경력 직무가 한 공고로 묶여도 직무마다 고용 형태가 남아 필터가 직무 단위로 거를 수 있다."""
    a = jp.to_job_posting(_row(source="group:hanwha", source_id="1", org="한화오션", provider="한화",
                               title="[한화오션] 2026년 하반기 신입사원 채용 (설계)"))
    b = jp.to_job_posting(_row(source="group:hanwha", source_id="2", org="한화오션", provider="한화",
                               title="[한화오션] 2026년 하반기 경력사원 채용 (설계)", url="https://example.com/2"))
    [merged] = jp.bundle([a, b])
    assert merged["employmentTypes"] == ["신입", "경력"]
    assert [pos["employmentTypes"] for pos in merged["positions"]] == [["신입"], ["경력"]]


def test_bundle_rolling_into_one_company_posting():
    rows = [("1", "2026-09-29", "[CJ대한통운] '물류IT 컨설팅' 경력사원 모집"),
            ("2", "2026-10-06", "[CJ대한통운] '클라우드 보안 담당자' 경력사원 모집"),
            ("3", "2026-10-12", "CJ대한통운 건설부문<BR>건축시공(PJT계약직) 채용")]
    items = [jp.to_job_posting(_row(source="group:cj", source_id=i, org="CJ대한통운", provider="CJ", posted=d,
                                    due=None, title=t)) for i, d, t in rows]
    out = jp.bundle(items)
    assert len(out) == 1
    p = out[0]
    assert p["title"] == "CJ대한통운 수시채용"
    assert p["startAt"].startswith("2026-10-12")  # 가장 최근 직무 날짜에 표시
    assert p["positions"][0]["name"] == "CJ대한통운 건설부문 건축시공(PJT계약직) 채용"
    assert len(p["positions"]) == 3


def test_bundle_title_without_common_body():
    assert jp._bundle_title("CJ대한통운", ["[CJ대한통운] 'A' 모집", "[CJ대한통운] 'B' 모집"], False) \
        == "CJ대한통운 채용 (2개 직무)"
    assert jp._bundle_title("SK ecoplant", ["2026년 SK에코플랜트 A 채용", "2026년 SK에코플랜트 B 채용"], False) \
        == "SK ecoplant 채용 (2개 직무)"


def test_bundle_same_company_connected_by_start_or_end():
    def mk(i, posted, due, title):
        return jp.to_job_posting(_row(source="group:hyundai", source_id=i, org="현대자동차", provider="현대자동차",
                                      posted=posted, due=due, title=title))
    items = [mk("1", "2025-01-01", "20261231", "아산공장 촉탁계약직 상시 채용"),
             mk("2", "2026-10-07", "20261231", "신사업 전략 리서치"),
             mk("3", "2026-10-07", "20261031", "SW 개발"),
             mk("4", "2026-09-01", "20260930", "별도 공고")]
    out = jp.bundle(items)
    assert len(out) == 2
    big = next(p for p in out if len(p["positions"]) == 3)
    assert big["startAt"].startswith("2025-01-01") and big["endAt"].startswith("2026-12-31")
    assert [pos["endAt"][:10] for pos in big["positions"]] == ["2026-12-31", "2026-12-31", "2026-10-31"]


def test_bundle_group_affiliates_and_mixed_sources():
    sk1 = jp.to_job_posting(_row(source="group:sk", source_id="1", org="SK hynix", provider="SK",
                                 posted="2026-10-07", due="20261021", title="반도체 공정 엔지니어"))
    sk2 = jp.to_job_posting(_row(source="group:sk", source_id="2", org="SK telecom", provider="SK",
                                 posted="2026-10-07", due="20261031", title="AI 서비스 개발"))
    # 같은 그룹 사이트라도 계열사마다 따로 (자소설닷컴처럼 회사별 채용)
    out = jp.bundle([sk1, sk2])
    assert sorted(p["companyName"] for p in out) == ["SK hynix", "SK telecom"]
    # 출처가 달라도, 수시와 기간 공고가 섞여도 같은 날 같은 회사는 하나
    a = jp.to_job_posting(_row(source="rallit", source_id="1", org="미리디", posted="2026-10-20", due=None, title="A"))
    b = jp.to_job_posting(_row(source="work24", source_id="2", org="미리디", provider="사람인",
                               posted="2026-10-20", due="20261120", title="B"))
    out = jp.bundle([a, b])
    assert len(out) == 1 and out[0]["isRolling"] is False and out[0]["endAt"].startswith("2026-11-20")
    # 공공기관 그룹 사이트는 그룹으로 묶지 않는다
    assert jp.to_job_posting(_row(source="group:bok", org="한국은행", provider="한국은행"))["groupKey"] is None


def test_work24_enterprise_type_and_foreign_tag():
    """고용24 기업형태 검색에서 받은 공고는 고용24가 매긴 형태를 쓰고, 외국계는 태그로 알린다."""
    assert jp.company_type("work24", "사람인", {"enterprise": "대기업"}) == "대기업"
    assert jp.company_type("work24", "사람인", {"enterprise": "공기업"}) == "공기업"
    p = jp.to_job_posting(_row(source="work24", provider="잡코리아", raw={"enterprise": "외국계기업"}))
    assert p["companyType"] == "기타기업"
    assert "외국계기업" in p["tags"]


def test_company_type_from_same_company_elsewhere():
    """IT 검색어로 받은 고용24 공고도 같은 회사가 다른 출처에서 대기업으로 확인되면 대기업."""
    items = [jp.to_job_posting(_row(source="group:cj", org="CJ올리브영")),
             jp.to_job_posting(_row(source="work24", org="씨제이올리브영 주식회사", provider="사람인"))]
    jp._fill_company_types(items)
    assert [p["companyType"] for p in items] == ["대기업", "대기업"]


def test_clean_company_drops_legal_marks():
    assert jp.clean_company("(주）맥서브（Maxerve Co．，Ltd．）") == "맥서브"
    assert jp.clean_company("에코인사이트 주식회사(Eco Insight Co.,Ltd.)") == "에코인사이트"
    assert jp.clean_company("농업회사법인 팜에이트 주식회사 (이천지점)") == "팜에이트"
    assert jp.clean_company("SK(주) AX") == "SK AX"
    assert jp.clean_company("(주)") == "(주)"


def test_intern_position_type():
    """신입 대상 체험형 인턴은 직무 고용 형태가 인턴."""
    p = jp.to_job_posting(_row(source="alio_web", title="2026년 체험형 청년인턴 채용", provider=None))
    assert "인턴" in p["employmentTypes"]
    assert p["positions"][0]["employmentType"] == "인턴"


def test_vanished_posting_from_full_list_source_is_closed_early(tmp_path, monkeypatch):
    """그룹 사이트 마지막 정상 수집에서 사라진 공고는 마지막으로 보인 날 마감. 고용24(새 공고만 받음)는 그대로."""
    from datetime import date
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "group:sk", "1", "데이터 엔지니어", "SK telecom", "https://s/1", posted="2026-10-01", due="2026-10-30")
    db.upsert(con, "work24", "2", "백엔드 개발자", "B사", "https://w/2", posted="2026-10-01", due="2026-10-30")
    con.execute("UPDATE postings SET last_seen = '2026-10-10T07:00:00'")
    db.set_health(con, "group:sk", 10)
    db.set_health(con, "group:lg", 0, error="접속 실패")
    con.execute("UPDATE source_health SET last_run = '2026-10-12T07:00:00'")
    con.commit()
    items = {p["companyName"]: p for p in jp.list_job_postings(con, since=date(2026, 10, 1))}
    assert items["SK telecom"]["endAt"].startswith("2026-10-10") and "조기 마감" in items["SK telecom"]["tags"]
    assert items["B사"]["endAt"].startswith("2026-10-30") and "조기 마감" not in items["B사"]["tags"]


def test_non_group_company_site_is_not_conglomerate():
    assert jp.company_type("group:woowahan", "우아한형제들", {}) == "기타기업"
    assert jp.company_type("group:hd", "HD현대", {}) == "대기업"


def test_new_posting_is_judged_across_sources_and_bundles(tmp_path, monkeypatch):
    """새 공고 판단: 다른 출처에서 먼저 본 공고는 새 공고가 아니고, 회사 채용에 직무가 더해지면 lastAddedAt이 바뀐다."""
    from datetime import date
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "group:samsung", "1", "2026년 하반기 3급 신입사원 채용", "삼성전자", "https://s/1",
              posted="2026-10-01", due="2026-10-30")
    db.upsert(con, "work24", "x", "[삼성전자] 2026년 하반기 3급 신입사원 채용", "삼성전자(주)", "https://w/x",
              posted="2026-10-01", due="2026-10-30", provider="잡코리아")
    db.upsert(con, "rallit", "2", "백엔드 개발자", "B사", "https://b/2", posted="2026-10-05", due="2026-10-30")
    db.upsert(con, "rallit", "3", "프론트엔드 개발자", "B사", "https://b/3", posted="2026-10-05", due="2026-10-30")
    con.execute("UPDATE postings SET first_seen = '2026-10-02T07:00:00'")
    con.execute("UPDATE postings SET first_seen = '2026-10-21T07:00:00' WHERE source_id IN ('x', '3')")
    con.commit()
    items = {p["companyName"]: p for p in jp.list_job_postings(con, since=date(2026, 10, 1))}
    samsung, b = items["삼성전자"], items["B사"]
    assert samsung["firstSeenAt"].startswith("2026-10-02") and not jp.is_new(samsung, date(2026, 10, 21))
    assert b["firstSeenAt"].startswith("2026-10-02") and b["lastAddedAt"].startswith("2026-10-21")
    assert jp.is_new(b, date(2026, 10, 21))


def test_bundle_same_company_written_differently_is_not_group():
    """그룹 사이트 'CJ대한통운'과 고용24 '씨제이대한통운'은 한 회사: 'CJ그룹'으로 보이지 않고 사이트 표기를 쓴다."""
    a = jp.to_job_posting(_row(source="group:cj", source_id="1", org="CJ대한통운", provider="CJ",
                               posted="2026-10-07", due="20261031", title="물류 관리"))
    b = jp.to_job_posting(_row(source="work24", source_id="2", org="씨제이대한통운(주)", provider="사람인",
                               posted="2026-10-07", due="20261031", title="운전원 모집"))
    out = jp.bundle([b, a])
    assert len(out) == 1 and out[0]["companyName"] == "CJ대한통운"
    assert not any(pos["name"].startswith("[") for pos in out[0]["positions"])


def test_due_time_from_source_data():
    """마감 시각을 아는 출처는 그 시각을 쓰고(17시 마감을 23:59로 보이면 놓친다), 모르면 그날 끝."""
    from datetime import date
    assert jp.due_time({"period": "2026.10.21 11:00~2026.10.25 17:00"}, date(2026, 10, 25)) == "17:00"
    assert jp.due_time({"end_date": "2026-10-31T14:59:00.000Z"}, date(2026, 10, 31)) == "23:59"
    assert jp.due_time({"x": "2026-12-31 00:00:00"}, date(2026, 12, 31)) is None
    assert jp.due_time({"x": "2026-10-20 18:00"}, date(2026, 10, 25)) is None
    p = jp.to_job_posting(_row(due="20261025", raw={"receiveEndDatetime": "2026-10-25 15:00:00"}))
    assert p["endAt"] == "2026-10-25T15:00:00+09:00" and p["positions"][0]["endAt"] == p["endAt"]
    assert jp.to_job_posting(_row(due="20261025"))["endAt"] == "2026-10-25T23:59:59+09:00"


def test_vanished_posting_on_company_ats_site(tmp_path, monkeypatch):
    """회사 채용 사이트(recruiter)는 그 회사의 마지막 정상 확인에서 사라지면 조기 마감. 확인이 실패한 회사는 판단하지 않는다."""
    from datetime import date
    from collector import details
    from collector.sources import ats
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()
    ats.discover(con)  # watch_targets 표 (대한항공 기본 등록)
    for host, err in [("a.recruiter.co.kr", None), ("b.recruiter.co.kr", "Timeout")]:
        con.execute("INSERT INTO watch_targets(platform,host,first_seen,last_checked,last_error) VALUES('recruiter',?,?,?,?)",
                    (host, "2026-10-01", "2026-10-12T07:00:00", err))
        db.upsert(con, "recruiter", f"{host}:1", f"{host[0]} 공고", f"{host[0].upper()}사", f"https://{host}/1",
                  posted="2026-10-01", due="2026-10-30", provider=host)
    con.execute("UPDATE postings SET last_seen = '2026-10-10T07:00:00'")
    con.commit()
    items = {p["companyName"]: p for p in jp.list_job_postings(con, since=date(2026, 10, 1))}
    assert "조기 마감" in items["A사"]["tags"] and "조기 마감" not in items["B사"]["tags"]


def test_bundle_drops_reposted_same_position():
    """같은 사이트에 번호만 다르게 다시 올린 같은 공고(이름·기간이 같음)는 직무 목록에 한 번만."""
    a = jp.to_job_posting(_row(source="greeting", source_id="h:1", org="넛지헬스케어", title="백엔드 개발 산업기능요원 모집"))
    b = jp.to_job_posting(_row(source="greeting", source_id="h:2", org="넛지헬스케어", title="백엔드 개발  산업기능요원 모집"))
    c = jp.to_job_posting(_row(source="greeting", source_id="h:3", org="넛지헬스케어", title="프론트엔드 개발 모집"))
    out = jp.bundle([a, b, c])
    assert len(out) == 1 and len(out[0]["positions"]) == 2


def test_generic_home_url_replaced_by_specific_source_url():
    """HD현대 채용 사이트는 공고별 주소가 없어, 같은 공고의 recruiter 상세 주소로 지원하게 한다."""
    hd = _row(source="group:hd", source_id="1", org="HD현대삼호", url="https://recruit.hd.com/kr", title="항만크레인 품질")
    rc = (2, "recruiter", "hd.recruiter.co.kr:9", "항만크레인 품질", "HD현대삼호", "https://hd.recruiter.co.kr/career/jobs/9",
          "hd.recruiter.co.kr", "2026-10-01", "20261020", "{}", "2026-10-02T07:00:00", "2026-10-19T07:00:00")
    rep, _ = jp.merge_group([hd, rc])
    assert rep["applyUrl"] == rep["positions"][0]["applyUrl"] == "https://hd.recruiter.co.kr/career/jobs/9"


def test_list_cache_serves_stale_then_refreshes(tmp_path, monkeypatch):
    """DB가 바뀌면 직전 목록으로 바로 답하고, 뒤에서 새로 계산한 목록으로 바꿔 끼운다."""
    import time

    from app import main
    path = tmp_path / "jobs.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(main, "DB_PATH", path)
    monkeypatch.setattr(main, "_list_cache", {})
    con = db.connect()
    db.upsert(con, "rallit", "1", "백엔드 개발자", "A사", "https://a/1", posted="2026-10-01", due="2099-10-30")
    con.commit()
    from collector import details
    dcon = details.connect()
    assert len(main._cache_entry(dcon)["items"]) == 1
    db.upsert(con, "rallit", "2", "프론트엔드 개발자", "B사", "https://b/2", posted="2026-10-01", due="2099-10-30")
    con.commit()
    assert len(main._cache_entry(dcon)["items"]) == 1  # 직전 결과로 바로 답한다
    for _ in range(50):
        if len(main._cache_entry(dcon)["items"]) == 2:
            break
        time.sleep(0.1)
    assert len(main._cache_entry(dcon)["items"]) == 2


def test_structured_employment_terms_are_not_lost():
    assert jp.employment_types("demoday", "{}", "개발자 채용", {"employmentType": "FULL_TIME"}) == ["정규직"]
    assert jp.employment_types("alio_api", "{}", "직원 채용", {"hireTypeNmLst": "정규직"}) == ["정규직"]
    assert jp.employment_types("demoday", "{}", "개발자 채용", {"employmentType": "CONTRACTOR"}) == ["계약직"]
    assert jp.employment_types("alio_api", "{}", "직원 채용", {"hireTypeNmLst": "비정규직"}) == ["계약직"]
    assert jp.employment_types("alio_api", "{}", "직원 채용", {"hireTypeNmLst": "무기계약직"}) == ["정규직"]
    assert "정규직" not in jp.employment_types("demoday", "{}", "정규직 전환형 인턴", {"employmentType": "INTERN"})
    assert jp._position_type([]) == ""


def test_alio_web_retains_new_and_experienced_values():
    assert jp.employment_types("alio_web", '{"recrutSeNm":"신입+경력"}', "직원 채용", {"recrutSeNm": "신입+경력"}) == ["신입", "경력"]


def test_demoday_prefers_verified_original_application_url():
    raw={'originalApplyUrl':'https://www.wanted.co.kr/wd/394832'}
    posting=jp.to_job_posting(_row(source='demoday',url='https://demoday.co.kr/recruits/39864',raw=raw))
    assert posting['applyUrl']==raw['originalApplyUrl']
    assert posting['positions'][0]['applyUrl']==raw['originalApplyUrl']
    raw['originalApplyUrl']='https://www.wanted.co.kr.evil.test/wd/1'
    assert jp.to_job_posting(_row(source='demoday',raw=raw))['applyUrl']=='https://example.com/1'


def test_category_guessed_flag_and_sentence_fallback():
    # 단서가 없어 기본값으로 둔 직무만 표시한다 (맞춤 추천이 요건 문장으로 다시 정한다, EXP-0042)
    assert jp.category_match("신입사원 모집", {}) == (jp.DEFAULT_CATEGORY, False)
    assert jp.category_match("백엔드 개발자", {}) == ("IT·인터넷", True)
    assert jp.category_from_sentences(["간호사 면허 소지자", "병동 근무 경험", "Excel 가능자"]) == "전문·특수직"
    assert jp.category_from_sentences(["성실한 분"]) is None
