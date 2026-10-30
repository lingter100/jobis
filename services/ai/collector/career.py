"""공고별 모집 경력 구분: 신입 / 신입·경력 / 경력 / 미표기.

출처마다 경력 정보가 다른 필드·값으로 들어 있어 하나로 맞춘다. 구조화된 값이 있으면 그것을, 없으면 제목을 본다.
결과는 {"N", "C"}의 부분집합(N=신입 지원 가능, C=경력 모집)으로 계산하고, 같은 공고 묶음은 합집합을 쓴다.
놓치지 않기 원칙: 애매하면 신입을 포함하는 쪽(신입·경력)으로 둔다.
"""
import json
import re

N, C = "N", "C"

# "남녀무관"·"학력무관"·"나이무관"은 경력 조건이 아니다. 경력 무관만 신입으로 본다
TITLE_NEW = re.compile(r"신입|인턴|경력\s*(무관|관계\s*없)|New\s*Grad|Entry|Junior|주니어|졸업\s*예정|채용형\s*인턴|체험형", re.I)
# "경력단절 여성"·"경력보유 여성"은 지원자 대상이지 경력 요구가 아니다
TITLE_CAREER = re.compile(r"경력(?!\s*(무관|관계\s*없|단절|보유))|시니어|(?<![A-Za-z])Senior(?![A-Za-z])|(?<![A-Za-z])Lead(?![A-Za-z])|팀장|"
                          r"(?<![A-Za-z])Principal(?![A-Za-z])|\d+\s*년\s*(이상|차)|책임|수석|과장|차장|부장", re.I)

RECRUITER = {"NEW": {N}, "INTERNSHIP": {N}, "CAREER": {C}, "NEW_CAREER": {N, C}, "ANY": {N, C}, "FIELD_DIFFERENCE": {N, C}}
RALLIT_NEW = {"BEGINNER", "IRRELEVANT"}
RALLIT_BOTH = {"JUNIOR"}


def _from_text(v):
    """'신입', '경력', '신입/경력', '무관', '인턴' 같은 한글 값."""
    v = str(v or "")
    out = set()
    if re.search(r"신입|인턴|무관|산학", v):
        out.add(N)
    if re.search(r"경력(?!\s*무관)", v):
        out.add(C)
    if "무관" in v:
        out.add(C)
    return out


def of_posting(source, raw, title):
    try:
        d = json.loads(raw) if raw else {}
    except Exception:
        d = {}
    if not isinstance(d, dict):
        d = {}
    s = source.split(":")[0]
    found = None
    if s in ("alio_api", "alio_gap", "alio_web") and d.get("recrutSeNm"):
        found = _from_text(d["recrutSeNm"])
    elif s == "recruiter" and d.get("careerType") in RECRUITER:
        found = set(RECRUITER[d["careerType"]])
    elif s == "demoday" and d.get("experienceRequirements"):
        e = d["experienceRequirements"]
        found = {N} if e == "entry" else ({N, C} if e == "any" else {C})
    elif s == "rallit" and d.get("jobLevels"):
        lv = set(d["jobLevels"])
        found = set()
        if lv & (RALLIT_NEW | RALLIT_BOTH):
            found.add(N)
        if lv - RALLIT_NEW:
            found.add(C)
        if "IRRELEVANT" in lv:
            found.add(C)
    elif s == "group" and (d.get("careerTypeName") or d.get("career")):
        found = _from_text(d.get("careerTypeName") or d.get("career"))
    elif s == "careerlink" and d.get("career"):
        found = _from_text(d["career"])
    by_title = _from_title(title)
    if found:
        # 출처 값이 한쪽만 말하는데 제목이 반대쪽만 분명히 말하면 제목을 따른다.
        # 리크루터 등에서 "경력직 컨설턴트"가 careerType=NEW로 들어오는 경우가 있다
        if len(found) == 1 and len(by_title) == 1 and found != by_title:
            return by_title
        return found
    return by_title


def _from_title(title):
    t = title or ""
    out = set()
    if TITLE_NEW.search(t):
        out.add(N)
    if TITLE_CAREER.search(t):
        out.add(C)
    return out


def label(sets):
    if N in sets and C in sets:
        return "신입·경력"
    if N in sets:
        return "신입"
    if C in sets:
        return "경력"
    return "미표기"


# --- 채용 대상: 일반 / 제한경쟁(장애·보훈 등) ---
# 장애인·보훈 대상자만 지원할 수 있는 공고를 구분한다. 일반과 함께 뽑으면 '일반'으로 둔다(지원 가능하므로).
# 기관 이름("중앙보훈병원", "한국장애인개발원"), 장애인을 돕는 일자리("발달장애인 주간활동"), "장애인 우대"는 제한이 아니다.
RESTRICT = re.compile(
    r"장애인?\s*(만\s*(채용|모집)|제한|전형|특별\s*(채용|고용)|구분\s*모집|트랙)|"
    r"[(\[]\s*장애(인)?\s*[)\]]|[,·/]\s*장애(인)?\s*[)\]]|"
    r"장애인?\s*채용(?!\s*우대)|"
    r"보훈\s*(제한|전형|특별|채용|대상|구분)|[(\[,·/]\s*보훈\s*[)\],·/]|"
    r"장애(인)?\s*[·,/]\s*(보훈|상이)|보훈\s*[·,/]\s*장애|"
    r"국가유공자\s*(채용|제한|전형|특별)|상이군경|사회형평|취업지원\s*대상자?\s*(제한|전형|채용|보훈)")
GENERAL_TOO = re.compile(r"일반(?!\s*기능)|공개\s*경쟁|공개\s*채용|공채")


def track_of(title):
    t = title or ""
    if RESTRICT.search(t) and not GENERAL_TOO.search(t):
        return "제한경쟁"
    return "일반"
