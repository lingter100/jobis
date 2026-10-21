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
    # 상세 화면의 본문 즉석 수집은 네트워크를 쓰므로 막는다
    monkeypatch.setattr(main.details, "fetch_one", lambda con, row_id: ("ok", "<p>본문</p>"))
    con = db.connect()
    db.upsert(con, "rallit", "1", "백엔드 개발자", "B사", "https://b/1", posted="2026-10-01", due="2099-10-30")
    db.log_run(con, "rallit", db.now(), 1, 1, 0)
    con.close()
    client = TestClient(main.app)
    body = client.get("/api/v1/job-postings").json()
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


def test_category_ignores_english_substrings():
    assert jp.category_of("경력사원 인재풀 등록", {"type": "recruit"}) == "경영·사무"
    assert jp.category_of("UI 디자이너", {}) == "디자인"
    assert jp.category_of("백엔드 개발자", {}) == "IT·인터넷"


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
