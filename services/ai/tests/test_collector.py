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
