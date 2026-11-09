"""자연어 추천 질의 → 추천 조건·프로필 (S15P31B103-331).

규칙 해석은 항상 동작하는 기본 경로다. 모델 해석(GPU 작업자)이 붙어도 결과 모양은 같고,
작업자가 없거나 늦으면 이 결과를 쓴다. 사용자가 화면에서 고칠 수 있도록 조건은 기존 선택지 값만 낸다.
"""
import re

from app.job_postings import CATEGORY_PATTERNS
from app.recommend import regions_of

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
        "profile": {"skills": skills, "keywords": [], "experiences": [text] if text else []},
        "source": "rule",
    }
