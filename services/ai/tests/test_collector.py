"""수집기 소스 위생 검사 + 핵심 규칙 단위 시험.  uv run pytest  (services/ai 에서)"""
import json
import pathlib
import warnings

ROOT = pathlib.Path(__file__).resolve().parent.parent


def test_no_control_chars():
    """정규식의 \b가 백스페이스 문자로 바뀌어 저장되는 사고 방지."""
    bad = [str(p) for p in (ROOT / "collector").rglob("*.py")
           if any(ch in p.read_text(encoding="utf-8") for ch in ("\x08", "\x0c", "\x07"))]
    assert not bad, bad


def test_all_modules_compile():
    """스크립트로 소스를 고칠 때 이스케이프가 깨져 문법 오류가 나는 사고 방지."""
    for p in [*(ROOT / "collector").rglob("*.py"), *(ROOT / "app").rglob("*.py")]:
        with warnings.catch_warnings():
            warnings.simplefilter("error", SyntaxWarning)
            compile(p.read_text(encoding="utf-8"), str(p), "exec")


def test_robots_rfc9309():
    from collector import net
    g = net.parse_robots("User-agent: *\nAllow: /\nDisallow: /x\n")
    assert not net.rules_allow(g, "/x/y")
    g = net.parse_robots("User-agent: *\nDisallow: /\nAllow: /portal/\n")
    assert net.rules_allow(g, "/portal/a") and not net.rules_allow(g, "/other")


def test_due_date_normalized():
    """출처마다 다른 마감일 형식 통일. 그리팅은 세계 표준시라 한국 시간으로 하루가 넘어갈 수 있다."""
    from collector import db
    assert db.norm_due("2026-10-02") == "20261002"
    assert db.norm_due("20261019") == "20261019"
    assert db.norm_due("2026-10-11T14:59:59Z") == "20261011"
    assert db.norm_due("2026-10-11T15:30:00Z") == "20261012"
    assert db.norm_due("상시") is None and db.norm_due(None) is None


def test_career_and_track():
    from collector import career as c
    assert c.label(c.of_posting("recruiter", json.dumps({"careerType": "NEW"}), "")) == "신입"
    assert c.label(c.of_posting("alio_api", json.dumps({"recrutSeNm": "신입+경력"}), "")) == "신입·경력"
    assert c.label(c.of_posting("demoday", json.dumps({"experienceRequirements": "3-5"}), "")) == "경력"
    assert c.label(c.of_posting("work24", "{}", "백엔드 개발자 (신입/경력)")) == "신입·경력"
    assert c.label(c.of_posting("work24", "{}", "백엔드 개발자")) == "미표기"
    # "사무관리"·"남녀무관" 속 "무관"은 경력 무관이 아니다
    assert c.label(c.of_posting("work24", "{}", "일반 사무관리 직원 모집")) == "미표기"
    assert c.label(c.of_posting("work24", "{}", "매장 미화원 모집 (남녀무관)")) == "미표기"
    assert c.label(c.of_posting("work24", "{}", "노무관리 경력사원 채용")) == "경력"
    assert c.label(c.of_posting("work24", "{}", "서버관제 채용(경력무관)")) == "신입"
    assert c.label(c.of_posting("work24", "{}", "경력단절예방사업 담당자 모집")) == "미표기"
    # 출처 값과 제목이 정반대면 제목을 따른다
    assert c.label(c.of_posting("recruiter", json.dumps({"careerType": "NEW"}), "EY한영 법무실 경력직 채용")) == "경력"
    assert c.label(c.of_posting("recruiter", json.dumps({"careerType": "NEW_CAREER"}), "경력직 채용")) == "신입·경력"
    assert c.track_of("청년인턴(장애) 채용 공고") == "제한경쟁"
    assert c.track_of("[중앙보훈병원] 전문의 채용") == "일반"
    assert c.track_of("서울지역 사무지원 계약직 채용(장애인 우대)") == "일반"


def test_missing_key_is_reported():
    """키가 없으면 0건으로 조용히 넘기지 않고 MissingKey를 던진다."""
    import os

    import pytest

    from collector import config
    os.environ.pop("ZZ_NOT_SET_KEY", None)
    with pytest.raises(config.MissingKey):
        config.require_key("ZZ_NOT_SET_KEY")


def test_ats_discovers_company_sites_written_in_postings(tmp_path, monkeypatch):
    """공고 원문에 적힌 회사 채용 사이트(recruiter·그리팅)를 감시 대상으로 등록한다. 플랫폼 공용 주소는 제외."""
    from collector import db, details
    from collector.sources import ats
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()
    db.upsert(con, "work24", "1", "공고", "GS리테일", "https://w/1")
    details.save(con, 1, "ok", "<p>지원: https://GSRetail.recruiter.co.kr/career/home , www.recruiter.co.kr</p>")
    con.commit()
    ats.discover(con)
    hosts = {r[0] for r in con.execute("SELECT host FROM watch_targets")}
    assert "gsretail.recruiter.co.kr" in hosts and "koreanair.recruiter.co.kr" in hosts
    assert "www.recruiter.co.kr" not in hosts


def test_toss_company_and_due_in_title():
    from datetime import date
    from collector.sources.groups import toss
    assert [toss._company(s) for s in ["증권", "토스", "토스 외 3개 계열사"]] == ["토스증권", "토스", "토스"]
    assert toss._due("Data Engineer 집중채용 (~10/25)", date(2026, 10, 21)) == "2026-10-25"
    assert toss._due("연말 채용 (~1/5)", date(2026, 12, 1)) == "2027-01-05"
    assert toss._due("Account Manager") is None


def test_recruiter_company_name():
    """recruiter 공고 회사명: 제목 [회사] 머리말 > 주소를 적은 공고들의 회사명 > 호스트 이름."""
    from collector.sources import ats
    assert ats.org_for("[ABL생명] 총무지원팀 계약직 채용", "abl.recruiter.co.kr") == "ABL생명"
    assert ats.org_for("[경력] 데이터 엔지니어", "k-water.recruiter.co.kr", "한국수자원공사") == "한국수자원공사"
    assert ats.org_for("사무직", "x.recruiter.co.kr") == "x"
    assert ats._company_name(["한국수자원공사", "한국수자원공사", "(주)대행사"]) == "한국수자원공사"
    assert ats._company_name(["A사", "B사"]) is None


def test_work24_keyword_in_title():
    """고용24 검색어는 제목에서만, 영문 검색어는 단어로만 찾는다."""
    from collector.sources import work24
    assert work24.title_matches("AI 엔지니어") and work24.title_matches("IT보안 영업") and work24.title_matches("웹디자이너")
    assert work24.title_matches("Data Analyst") and work24.title_matches("Sr. Backend Engineer")
    assert not work24.title_matches("MAIN 생산직") and not work24.title_matches("UNIT 관리") and not work24.title_matches("사무직")
