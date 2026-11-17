"""문장으로 찾기의 핵심어 추출과 핵심어 기반 추천 (EXP-0168)."""
from datetime import date

import pytest

from app import recommend
from app.job_postings import list_job_postings
from app.nl_query import keywords_of, parse
from collector import db


@pytest.mark.parametrize(("text", "expected"), [
    ("병원에서 일하고싶어", ["병원"]),
    ("호텔에서 일하고 싶어요", ["호텔"]),
    ("게임 회사 개발자", ["게임"]),                                   # 회사·개발자(직무 일반어)는 뺀다
    ("화장품 회사 마케팅 하고 싶어요", ["화장품"]),                    # 마케팅은 기술·분야가 맡는다
    ("어린이집 보육교사 자리", ["어린이집", "보육교사"]),
    ("서울에서 신입으로 AI 개발 쪽, Python이랑 LLM 써 본 경험 살릴 수 있는 곳", []),   # 조건·기술·일반 표현뿐
    ("공기업 사무직 정규직 원해요. 회계 자격증 있어요", []),
])
def test_keywords_of(text, expected):
    assert keywords_of(text, parse(text)["profile"]["skills"]) == expected
    assert parse(text)["profile"]["keywords"] == expected


@pytest.fixture()
def con(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    c = db.connect()
    rows = [(str(i), f"간호사 채용 {i}", f"가나다병원{i}") for i in range(6)]
    rows += [("10", "직업훈련 교사", "직업전문학교"), ("11", "취업상담사", "새로일하기센터"), ("12", "병동 간호사", "라마의원")]
    for sid, title, org in rows:
        db.upsert(con=c, source="rallit", source_id=sid, title=title, org=org, url=f"https://x/{sid}", due="2099-10-30")
    c.commit()
    return c


def engine(con):
    return recommend.Recommender(con, list_job_postings(con, since=date.today()), None, facts={})


def test_keyword_restricts_to_matching_postings(con):
    result = engine(con).recommend({}, {"keywords": ["병원"], "experiences": ["병원에서 일하고싶어"]}, 20)
    orgs = {it["companyName"] for it in result["items"]}
    assert all("병원" in o for o in orgs) and len(orgs) == 6                     # 직업훈련·상담 공고는 빠진다
    assert result["counts"]["keywordRestricted"] is True and result["counts"]["keywordMatched"] == 6
    assert result["items"][0]["recommendation"]["matchedKeywords"] == ["병원"]
    assert all(it["recommendation"]["keywordMatched"] for it in result["items"])


def test_rare_keyword_puts_matches_first_without_dropping_others(con):
    result = engine(con).recommend({}, {"keywords": ["의원"], "experiences": ["의원에서 일하고 싶어요"]}, 20)
    assert result["items"][0]["companyName"] == "라마의원"                        # 맞는 공고가 맨 앞에
    assert result["counts"]["keywordRestricted"] is False and len(result["items"]) == 9
    flags = [it["recommendation"]["keywordMatched"] for it in result["items"]]
    assert flags == [True] + [False] * 8                                           # 나머지는 조건만 맞는 공고로 표시


def test_keywords_skip_predicates_and_filler_words():
    """서술어·꾸밈말은 핵심어가 아니다. 공고 글에 흔한 말이 핵심어가 되면 엉뚱한 공고만 남는다(EXP-0178에서 발견)."""
    from app import nl_query

    assert nl_query.keywords_of("Java랑 Spring으로 프로젝트 해 봤어요") == ["프로젝트"]
    assert nl_query.keywords_of("병원 원무과에서 접수 해 봤습니다 어떤 회사가 맞을까요") == ["병원", "원무", "접수"]
    assert nl_query.keywords_of("쉬다가 다시 일하려고요 예전에 호텔 프런트 운영해 봤어요 그래서 관련해서 추천해 주세요") == ["호텔", "프런트"]
    assert nl_query.keywords_of("전공은 다른데 조금 다뤄요 산업재해 대응해 본 경험") == ["산업재해"]


@pytest.mark.parametrize(("text", "expected"), [
    ("서울에서 백엔드 신입 공고를 찾고 있어요", []),                    # "서울 백엔드 신입"과 같은 추천이 나와야 한다
    ("부산 채용 공고 알려줘", []),
    ("백엔드 포지션 추천해줘", []),
    ("IT 채용정보 알려줘", []),
    ("병원 구인 정보 보여줘", ["병원"]),
    ("병원이 들어간 공고문 찾아줘", ["병원"]),
    ("채용공고 중에 호텔 있는 거", ["호텔"]),
])
def test_job_search_words_are_not_keywords(text, expected):
    """공고를 찾는다는 말(공고·채용·모집·포지션)과 '~줘' 서술어는 핵심어가 아니다(S15P31B103-417)."""
    assert parse(text)["profile"]["keywords"] == expected
