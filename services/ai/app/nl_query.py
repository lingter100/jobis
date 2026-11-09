"""자연어 추천 질의 → 추천 조건·프로필 (S15P31B103-331).

규칙 해석은 항상 동작하는 기본 경로다. 모델 해석(GPU 작업자)이 붙어도 결과 모양은 같고,
작업자가 없거나 늦으면 이 결과를 쓴다. 사용자가 화면에서 고칠 수 있도록 조건은 기존 선택지 값만 낸다.
"""
import re

from app.job_postings import CATEGORY_PATTERNS
from app.recommend import REGIONS, regions_of

EMPLOYMENT = [
    ("신입", re.compile(r"신입|졸업\s*예정|사회\s*초년|주니어|첫\s*직장|경력\s*(없|무관)")),
    ("경력", re.compile(r"경력(?!\s*(없|무관))|시니어|\d+\s*년\s*(차|이상)|이직")),
    ("정규직", re.compile(r"(?<!비)정규직")),
    ("인턴", re.compile(r"인턴|intern", re.IGNORECASE)),
    ("계약직", re.compile(r"계약직|기간제|프리랜서")),
]
COMPANY = [
    ("대기업", re.compile(r"대기업|그룹사|재벌|삼성|현대|LG|SK|롯데|한화|포스코|CJ|카카오|네이버", re.IGNORECASE)),
    ("공기업", re.compile(r"공기업|공공\s*기관|공사|공단|공무직|정부\s*기관")),
    ("중견기업", re.compile(r"중견")),
    ("기타기업", re.compile(r"스타트업|중소기업|벤처")),
]
# 영문·숫자 기술명(Python, C++, Node.js, SQL). 일반 영단어는 뺀다
TECH = re.compile(r"(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9+#.]*[A-Za-z0-9+#](?![A-Za-z0-9])|(?<![A-Za-z0-9])[A-Za-z](?![A-Za-z0-9+#])")
STOP = {"a", "an", "and", "or", "the", "to", "of", "in", "on", "for", "with", "at", "is", "it", "i", "my", "me", "do", "be"}
# 한국어 기술·직무 역량 단서 (조건이 아닌 '기술·키워드'로 넘긴다)
KO_SKILLS = re.compile(
    r"머신\s*러닝|딥\s*러닝|인공\s*지능|자연어\s*처리|컴퓨터\s*비전|데이터\s*(분석|엔지니어링|시각화)|빅데이터|백엔드|프론트엔드|"
    r"풀스택|클라우드|보안|임베디드|회계|재무|세무|인사|마케팅|영업|기획|디자인|영상\s*편집|번역|통계|품질\s*관리|생산\s*관리|"
    r"물류|구매|전기|기계|토목|건축|간호|상담"
)


# 핵심어(EXP-0168): 조건·기술로 이미 쓰이는 말과 일반 표현을 뺀 명사. "병원에서 일하고싶어" → ["병원"].
# 추천은 핵심어가 공고명·회사명·직무명·분석 요건에 있는 공고를 우선(충분하면 그 공고만) 고른다.
JOSA = re.compile(r"(에서|에게|으로|부터|까지|처럼|이랑|이나|에도|에는|에서도|하고|랑|로|에|을|를|이|가|은|는|과|와|도|만|의|나)$")
STOP_WORDS = {
    "일", "일자리", "자리", "곳", "쪽", "회사", "기업", "직장", "업무", "경험", "관련", "분야", "정도", "이상", "이하", "근처", "지역",
    "근무", "출퇴근", "연봉", "야근", "사람", "저", "제가", "나", "수", "것", "거", "때", "년", "개월", "차", "주", "시간", "그냥",
    "아무", "아무거나", "원래", "전공", "졸업", "예정", "지원", "신입", "경력", "경력직", "정규직", "정직원", "계약직", "인턴", "알바",
    "아르바이트", "대기업", "공기업", "중견기업", "중견", "중소기업", "스타트업", "공공기관", "그룹사", "계열사", "재택", "원격", "해외",
    "외국", "단기", "장기", "자격증", "자격", "능력", "역량", "공부", "전공자", "도", "시", "구", "남부", "북부", "동부", "서부", "근교", "주변", "가까운", "집", "직무", "직군", "직종",
    # 직무 일반어: 분야 조건이 이미 거른다. 핵심어로 두면 같은 분야 공고가 모두 걸려 구분이 안 된다
    "개발", "개발자", "엔지니어", "디자이너", "디자인", "마케터", "마케팅", "기획", "기획자", "사무", "사무직", "행정", "행정직",
    "생산", "생산직", "영업", "영업직", "상담", "상담원", "연구", "연구원", "연구직", "관리", "관리자", "담당", "담당자", "직원",
    "매니저", "전문가", "보조", "기술직", "기능직", "현장직", "서비스직",
}
STOP_PREFIX = ("일하", "일할", "하고", "하는", "할래", "싶", "원하", "원해", "구하", "구해", "찾", "있", "없", "되", "될", "가능",
               "괜찮", "좋", "잘하", "했", "해봤", "해본", "써", "본", "살릴", "다니", "들어가", "일했", "만들", "다루")


def keywords_of(text, skills=()):
    """문장 → 핵심어(최대 6개). 영문 기술명·조건 단어·일반 표현은 뺀다."""
    region_words = {w for words in REGIONS.values() for w in words} | set(REGIONS)
    taken = {s.lower() for s in skills}
    out = []
    for word in re.findall(r"[가-힣]+", text or ""):
        # 영문 뒤에 붙은 조사("Python이랑"의 "이랑")와 두 글자 꾸밈말("쓰는", "있는")은 명사가 아니다
        if JOSA.fullmatch(word) or (len(word) == 2 and word[-1] in "는은을를이가에로도만의나고서"):
            continue
        base = word
        for _ in range(2):
            base = JOSA.sub("", base) if len(base) > 2 else base
        if (len(base) < 2 or base in STOP_WORDS or base.startswith(STOP_PREFIX) or base in region_words
                or base.lower() in taken or base.endswith(("시", "구", "군")) and base[:-1] in region_words):
            continue
        out.append(base)
    return _unique(out)[:6]


def _unique(items):
    out = []
    for item in items:
        if item and item not in out:
            out.append(item)
    return out


def parse(text):
    """문장 → {"conditions", "profile", "matched", "source"}. 해석하지 못한 조건은 비워 둔다(거르지 않음)."""
    text = (text or "").strip()[:1000]
    regions = regions_of(text)
    employment = [name for name, rx in EMPLOYMENT if rx.search(text)]
    if "신입" in employment and "경력" in employment and re.search(r"신입.{0,6}(이나|또는|/|,|·)\s*경력|경력.{0,6}(이나|또는|/|,|·)\s*신입", text) is None:
        # "경력 없는 신입"처럼 둘 다 걸리면 신입만 둔다
        employment.remove("경력")
    companies = [name for name, rx in COMPANY if rx.search(text)]
    categories = _unique(name for name, rx in CATEGORY_PATTERNS for m in [rx.search(text)] if m)[:3]
    brands = {"lg", "sk", "cj"}
    tech = [t for t in TECH.findall(text)
            if t.lower() not in STOP | brands and not (len(t) == 1 and t not in {"C", "R"})]
    ko = [re.sub(r"\s+", " ", m.group(0)) for m in KO_SKILLS.finditer(text)]
    skills = _unique([*tech, *ko])[:20]
    return {
        "conditions": {"categories": categories, "employmentTypes": employment, "companyTypes": companies,
                       "regions": sorted(regions)},
        "profile": {"skills": skills, "keywords": keywords_of(text, skills), "experiences": [text] if text else []},
        "source": "rule",
    }
