"""수집 DB(postings 표)의 공고를 웹 화면의 JobPosting 형태로 바꾼다.

- 같은 공고가 여러 출처(잡알리오 API·웹, 그룹 채용 사이트·고용24 등)에 함께 올라오므로
  collector.dedup의 묶음(posting_groups)마다 한 건으로 합친다. 정보가 많은 출처를 대표로 둔다.
- 출처가 주지 않는 값(자소서 문항, 조회수 등)은 지어내지 않고 빈 값·0으로 둔다.
- 마감일이 없는 공고는 수시채용으로 보고 시작일에만 표시한다. endAt은 시작일 끝으로 채운다.
"""
import html
import json
import os
import re
import sqlite3
import unicodedata
from collections import defaultdict
from datetime import date, datetime, timedelta

from collector import career, dedup, orgmap

# 같은 공고가 여러 출처에 있을 때 남길 순서 (구조화된 정보가 많은 출처가 앞)
SOURCE_PRIORITY = ["alio_api", "alio_gap", "group", "work24_gongchae", "recruiter", "greeting", "careerlink",
                   "applyin", "rallit", "demoday", "work24", "alio_web"]
SOURCE_LABEL = {"alio_api": "잡알리오", "alio_gap": "잡알리오", "alio_web": "잡알리오", "work24": "고용24",
                "work24_gongchae": "고용24 공채속보", "rallit": "랠릿", "demoday": "데모데이", "recruiter": "회사 채용 사이트",
                "greeting": "회사 채용 사이트", "careerlink": "회사 채용 사이트", "applyin": "회사 채용 사이트"}

# 그룹 채용 사이트 중 공공기관 (그룹으로 묶지 않는다)
PUBLIC_GROUPS = {"bok", "fss", "krx"}
# 그룹 채용 사이트 공고를 계열사 여럿이 함께 묶을 때 보여 줄 이름
GROUP_NAMES = {"samsung": "삼성그룹", "sk": "SK그룹", "lg": "LG그룹", "hyundai": "현대자동차그룹", "cj": "CJ그룹",
               "hanwha": "한화그룹", "lotte": "롯데그룹", "kt": "KT그룹", "kakao": "카카오", "naver": "네이버",
               "posco": "포스코그룹", "gscaltex": "GS칼텍스"}
COMPANY_SIZE = {"대기업": "대기업", "공기업": "공기업", "공공기관": "공기업", "중견기업": "중견기업"}
# 웹 기업 분류에 없는 형태는 기타기업으로 두고 태그로 알린다
FOREIGN = "외국계기업"

# 출처가 주는 직무 분류 필드 (제목과 함께 직무 분류에 쓴다)
CATEGORY_FIELDS = ["ncsCdNmLst", "tagList", "jobPartName", "jobRole", "jobGroupName", "jobGroupName2", "classCdNm",
                   "recruitSectorList", "jobSkillKeywords", "industry", "occupationalCategory", "type", "tags"]

# 앞에 있을수록 먼저 맞춘다. IT 표현은 개인 수집기의 IT 판정 사전에서 가져와 줄였다.
CATEGORY_RULES = [
    ("IT·인터넷", (r"전산(?!세무|회계)|정보보안|정보보호|정보시스템|정보기술|정보통신|(?<![A-Za-z])ICT(?![A-Za-z])|(?<![A-Za-z])IT(?![A-Za-z])|소프트웨어|(?<![A-Za-z])SW(?![A-Za-z])|개발자|"
                 r"백엔드|프론트엔드|풀스택|서버|앱\s*개발|웹\s*개발|데이터\s*(엔지니어|분석|사이언)|빅데이터|인공지능|(?<![A-Za-z])AI(?![A-Za-z])|"
                 r"머신러닝|딥러닝|(?<![A-Za-z])ML(?![A-Za-z])|(?<![A-Za-z])LLM(?![A-Za-z])|(?<![A-Za-z])AX(?![A-Za-z])|(?<![A-Za-z])DX(?![A-Za-z])|디지털|클라우드|DevOps|(?<![A-Za-z])SRE(?![A-Za-z])|인프라|네트워크|(?<![A-Za-z])QA(?![A-Za-z])|"
                 r"(?<![A-Za-z])DBA(?![A-Za-z])|데이터베이스|프로그래|Developer|Engineer|Software|Backend|Frontend|Java|Python|React")),
    ("연구개발·설계", r"연구|(?<![A-Za-z])R&D(?![A-Za-z])|설계|회로|반도체|공정\s*개발|선행\s*개발"),
    ("금융", r"금융|은행|증권|보험|자산\s*운용|투자|리스크|여신|수신|펀드|카드"),
    ("디자인", r"디자인|디자이너|(?<![A-Za-z])UX(?![A-Za-z])|(?<![A-Za-z])UI(?![A-Za-z])|(?<![A-Za-z])BX(?![A-Za-z])|그래픽"),
    ("마케팅·광고·홍보", r"마케팅|마케터|광고|홍보|브랜드|(?<![A-Za-z])PR(?![A-Za-z])|커뮤니케이션|콘텐츠\s*기획"),
    ("미디어", r"미디어|방송|기자|(?<![A-Za-z])PD(?![A-Za-z])|영상|편집|아나운서|출판"),
    ("영업·고객상담", r"영업|세일즈|(?<![A-Za-z])Sales(?![A-Za-z])|고객\s*(상담|지원|서비스|센터)|상담원|(?<![A-Za-z])CS(?![A-Za-z])"),
    ("무역·유통", r"무역|유통|물류|구매|(?<![A-Za-z])MD(?![A-Za-z])|머천다이저|(?<![A-Za-z])SCM(?![A-Za-z])|수출|수입|매장"),
    ("생산·제조", r"생산|제조|품질|설비|기능직|현장\s*직|정비|조립|기술직"),
    ("건설", r"건설|건축|토목|플랜트|시공|안전\s*관리|전기\s*(기사|직)|기계\s*직"),
    ("전문·특수직", r"의사|간호|약사|변호사|회계사|세무사|노무사|연구원\s*\(박사\)|교사|강사|사서|임상|보건|의료|운전|경비|조리"),
    ("경영·사무", r"경영|사무|행정|인사|총무|재무|회계|법무|기획|전략|일반직|사무직|경리"),
]
CATEGORY_PATTERNS = [(name, re.compile(rx, re.IGNORECASE)) for name, rx in CATEGORY_RULES]
# 분류 단서가 없으면 일반 사무 공고가 가장 흔해서 경영·사무로 둔다
DEFAULT_CATEGORY = "경영·사무"

# 데모데이 제목 머리말 "[채용] 회사 - "
TITLE_PREFIX = re.compile(r"^\s*\[\s*채용\s*\]\s*[^-]{1,40}?\s+-\s+")
# 회사명의 법인 표기 (앞·뒤·가운데 어디든)
LEGAL_NAME = re.compile(r"주식회사|유한회사|유한책임회사|\((주|유|재|사)\)|㈜|㈔|(농업|어업)회사법인|재단법인|사단법인|사회복지법인")
# 괄호 안 영문 표기·지점 표기: "에코인사이트(Eco Insight Co.,Ltd.)", "팜에이트(이천지점)"
NAME_PAREN = re.compile(r"\s*\((?:[^()가-힣]*|[^()]*(?:지점|지사|사업장|센터|본점|공장))\)")
# 출처가 시작일 자리에 넣는 자리채움 값
PLACEHOLDER_YEAR = 1990

INTERN = re.compile(r"인턴|Intern", re.IGNORECASE)
CONTRACT = re.compile(r"계약직|기간제|비정규|촉탁|파견|대체\s*인력|육아\s*휴직\s*대체")


def _raw(text):
    try:
        d = json.loads(text) if text else {}
    except json.JSONDecodeError:
        return {}
    return d if isinstance(d, dict) else {}


def _date(value):
    """YYYYMMDD / YYYY-MM-DD / YYYY.MM.DD / ISO 일시 → date. 못 읽으면 None."""
    digits = re.sub(r"\D", "", str(value or ""))[:8]
    if len(digits) != 8:
        return None
    try:
        return datetime.strptime(digits, "%Y%m%d").date()
    except ValueError:
        return None


def _base_source(source):
    return source.split(":")[0]


def company_type(source, provider, raw):
    s = _base_source(source)
    if s.startswith("alio"):
        return "공기업"
    if s == "group":
        return "공기업" if source.split(":")[1] in PUBLIC_GROUPS else "대기업"
    if s == "work24_gongchae":
        return COMPANY_SIZE.get((provider or "").strip(), "기타기업")
    # 고용24 기업형태 검색에서 받은 공고는 고용24가 매긴 형태를 쓴다
    return COMPANY_SIZE.get(raw.get("enterprise") or "", "기타기업")


def category_of(title, raw):
    hints = []
    for key in CATEGORY_FIELDS:
        v = raw.get(key)
        if isinstance(v, list):
            hints.extend(str(x) for x in v)
        elif v:
            hints.append(str(v))
    text = " ".join([title or "", *hints])
    for name, pattern in CATEGORY_PATTERNS:
        if pattern.search(text):
            return name
    return DEFAULT_CATEGORY


def employment_types(source, raw_text, title, raw):
    sets = career.of_posting(source, raw_text, title)
    out = []
    if career.N in sets:
        out.append("신입")
    if career.C in sets:
        out.append("경력")
    text = " ".join([title or "", str(raw.get("recrutSeNm") or ""), str(raw.get("hireTypeNmLst") or "")])
    if INTERN.search(text):
        out.append("인턴")
    if CONTRACT.search(text):
        out.append("계약직")
    return out


def clean_title(title):
    t = re.sub(r"<br\s*/?>", " ", title or "", flags=re.IGNORECASE)
    t = html.unescape(re.sub(r"<[^>]+>", "", t))
    return re.sub(r"\s+", " ", TITLE_PREFIX.sub("", t)).strip()


def clean_company(name):
    """출처마다 다른 법인 표기를 걷어 자소설닷컴처럼 회사 이름만 보이게 한다.
    "(주）맥서브（Maxerve Co．，Ltd．）" → "맥서브". 다 지우면 비는 이름은 원래대로 둔다."""
    raw = unicodedata.normalize("NFKC", name or "")
    out = NAME_PAREN.sub("", LEGAL_NAME.sub(" ", raw))
    out = re.sub(r"\s+", " ", out).strip(" ,.-")
    return out or re.sub(r"\s+", " ", raw).strip()


def _iso(d, end=False):
    return f"{d.isoformat()}T{'23:59:59' if end else '00:00:00'}+09:00"


def to_job_posting(row):
    """postings 표 한 줄 → JobPosting(dict). 날짜가 전혀 없으면 None."""
    row_id, source, source_id, title, org, url, provider, posted, due, raw_text, first_seen, _ = row
    raw = _raw(raw_text)
    start = _date(posted)
    if start and start.year < PLACEHOLDER_YEAR:
        start = None
    # 출처에 시작일이 없으면 처음 수집한 날을 쓴다 (지어내지 않고, 태그로 알린다)
    start_known = start is not None
    start = start or _date(first_seen)
    end = _date(due)
    if end and end.year >= 9999:
        end = None
    if start is None:
        return None
    rolling = end is None
    if end and end < start:
        start = end
    types = employment_types(source, raw_text, title, raw)
    category = category_of(title, raw)
    posting_id = f"{source}-{source_id}"
    tags = [SOURCE_LABEL.get(_base_source(source), provider or "회사 채용 사이트")]
    if _base_source(source) == "group" and provider:
        tags = [f"{provider} 채용 사이트"]
    if career.track_of(title) == "제한경쟁":
        tags.append("제한경쟁")
    if not start_known:
        tags.append("시작일 미표기")
    if raw.get("enterprise") == FOREIGN:
        tags.append(FOREIGN)
    title = clean_title(title)
    return {
        "id": posting_id,
        "companyName": clean_company(org or provider) or "회사명 미표기",
        "companyType": company_type(source, provider, raw),
        "title": title,
        "employmentTypes": types,
        "positions": [{
            "id": f"{posting_id}-1",
            # 본문(posting_details)을 찾기 위한 수집 DB 번호
            "rowId": row_id,
            "name": title,
            "category": category,
            "employmentType": _position_type(types),
            "applyUrl": url or "",
            "startAt": _iso(start),
            "endAt": _iso(end, end=True) if end else _iso(start, end=True),
            "isRolling": rolling,
            # 자소서 문항은 아직 수집하지 않는다 (공고 본문·첨부 분석 단계에서 채울 예정)
            "questions": [],
        }],
        "isRolling": rolling,
        "startAt": _iso(start),
        "endAt": _iso(end, end=True) if end else _iso(start, end=True),
        "writerCount": 0,
        "viewCount": 0,
        "bookmarkCount": 0,
        "homepageVisitCount": 0,
        "applyUrl": url or "",
        "tags": tags,
        # 그룹사 채용 사이트 공고면 그룹 키 (계열사를 그룹 하나로 묶는 데 쓴다)
        "groupKey": _group_key(source),
    }


def _group_key(source):
    if _base_source(source) != "group":
        return None
    key = source.split(":")[1]
    return None if key in PUBLIC_GROUPS else key


def _priority(source):
    s = _base_source(source)
    return SOURCE_PRIORITY.index(s) if s in SOURCE_PRIORITY else len(SOURCE_PRIORITY)


EMPLOYMENT_ORDER = ["신입", "경력", "인턴", "계약직"]


def _position_type(types):
    """직무 하나의 고용 형태. "체험형 청년인턴"처럼 신입 대상 인턴은 인턴으로 보인다."""
    if "인턴" in types:
        return "인턴"
    return next((t for t in EMPLOYMENT_ORDER if t in types), "신입")


def merge_group(rows):
    """같은 공고로 묶인 여러 출처의 행을 한 건으로 합친다. 대표는 정보가 많은 출처."""
    converted = [(r, to_job_posting(r)) for r in sorted(rows, key=lambda r: _priority(r[1]))]
    converted = [(r, p) for r, p in converted if p]
    if not converted:
        return None, None
    _, rep = converted[0]
    types = {t for _, p in converted for t in p["employmentTypes"]}
    rep["employmentTypes"] = [t for t in EMPLOYMENT_ORDER if t in types]
    rep["positions"][0]["employmentType"] = _position_type(rep["employmentTypes"])
    rep["startAt"] = min(p["startAt"] for _, p in converted)
    if rep["isRolling"]:
        # 대표 출처에 마감일이 없어도 다른 출처가 알려 주면 그 마감일을 쓴다
        dated = [p for _, p in converted if not p["isRolling"]]
        if dated:
            rep["isRolling"] = False
            rep["endAt"] = max(p["endAt"] for p in dated)
    tags = []
    for _, p in converted:
        for t in p["tags"]:
            if t not in tags:
                tags.append(t)
    rep["tags"] = tags
    rep["positions"][0].update(startAt=rep["startAt"], endAt=rep["endAt"], isRolling=rep["isRolling"])
    last_seen = max((r[11] or "") for r, _ in converted)
    return rep, last_seen


HEAD_BRACKET = re.compile(r"^\s*\[[^\]]{1,40}\]\s*")
# 공통 앞부분이 이런 말로 끝나야 공고 제목으로 읽힌다 ("2026년 SK에코플랜트"처럼 중간에서 잘린 것은 쓰지 않는다)
RECRUIT_WORD = re.compile(r"(채용|모집|공채|선발|인턴십?|채용형|공개경쟁)\S*$")


def _bundle_title(company, titles, rolling):
    """여러 직무 공고를 한 공고로 묶을 때의 제목.
    "[회사]" 머리말을 뺀 공통 앞부분이 "채용·모집" 등으로 끝나면(예: "2026년 하반기 경력사원 채용") 그것을 쓴다."""
    if rolling:
        return f"{company} 수시채용"
    heads = {m.group(0) if (m := HEAD_BRACKET.match(t)) else "" for t in titles}
    bodies = [HEAD_BRACKET.sub("", t) for t in titles]
    prefix = re.sub(r"[\s\[(\-–·/,:|'\"‘’“”]+$", "", os.path.commonprefix(bodies))
    balanced = prefix.count("(") <= prefix.count(")") and prefix.count("'") % 2 == 0
    if RECRUIT_WORD.search(prefix) and balanced:
        head = heads.pop() if len(heads) == 1 else ""
        return f"{head}{prefix}".strip()
    return f"{company} 채용 ({len(titles)}개 직무)"


def _connected(members):
    """같은 날 달력에 같은 회사가 두 번 나오지 않도록 이어 묶는다.
    시작일이 같거나, 마감일이 같거나, 둘 다 수시이면 같은 묶음 (A-B 시작일 같고 B-C 마감일 같으면 A·B·C 한 묶음)."""
    parent = list(range(len(members)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    seen = {}
    for i, p in enumerate(members):
        keys = [("start", p["startAt"][:10])]
        keys.append(("rolling",) if p["isRolling"] else ("end", p["endAt"][:10]))
        for key in keys:
            if key in seen:
                parent[find(i)] = find(seen[key])
            else:
                seen[key] = i
    groups = defaultdict(list)
    for i, p in enumerate(members):
        groups[find(i)].append(p)
    return list(groups.values())


def _bundle_key(p):
    # 그룹사 채용 사이트 공고도 계열사(SK하이닉스, SK텔레콤 …)마다 따로 묶는다. 자소설닷컴처럼 회사별 채용 한 건으로 보이고,
    # 그룹 하나로 묶으면 "SK그룹 채용 (161개 직무)"처럼 1년 내내 걸린 큰 묶음이 생긴다
    return ("company", orgmap.key(p["companyName"]))


def bundle(items):
    """자소설닷컴처럼 '공고 하나 = 회사의 채용 한 건, 안에 직무(직렬) 목록'으로 보여 주기 위해 묶는다.
    - 같은 회사(그룹사 사이트도 계열사별) 공고 중 시작일 또는 마감일이 같은 것끼리 이어서 한 공고로 묶는다.
      출처가 달라도 묶는다. 기간은 가장 이른 시작 ~ 가장 늦은 마감, 직무마다 자기 접수기간을 positions에 남긴다.
    - 수시 공고만 모인 묶음은 "회사 수시채용" 한 공고. 가장 최근에 올라온 직무 날짜에 표시해
      새 직무가 생기면 달력에 다시 보이게 한다."""
    buckets = defaultdict(list)
    for p in items:
        buckets[_bundle_key(p)].append(p)
    out = []
    for members in buckets.values():
        for group in _connected(members):
            out.append(group[0] if len(group) == 1 else _merge_bundle(group))
    return out


def _merge_bundle(members):
    rolling = all(p["isRolling"] for p in members)
    dated = [p for p in members if not p["isRolling"]]
    # 최근 직무가 앞에 오도록 (수시는 시작일이 직무마다 다르다)
    members = sorted(members, key=lambda p: (p["startAt"], p["id"]), reverse=rolling)
    first = members[0]
    companies = list(dict.fromkeys(p["companyName"] for p in members))
    group_key = first.get("groupKey")
    # 계열사가 여럿이면 그룹 이름으로 보이고, 직무에는 계열사를 붙여 구분한다
    multi = group_key and len(companies) > 1
    company = GROUP_NAMES.get(group_key, companies[0]) if multi else companies[0]
    positions = []
    for p in members:
        for pos in p["positions"]:
            if multi and p["companyName"] not in pos["name"]:
                pos = {**pos, "name": f"[{p['companyName']}] {pos['name']}"}
            positions.append(pos)
    types = {t for p in members for t in p["employmentTypes"]}
    tags = []
    for p in members:
        tags.extend(t for t in p["tags"] if t not in tags)
    titles = [p["title"] for p in members]
    merged = {
        **first,
        "id": min(p["id"] for p in members),
        "companyName": company,
        "title": _bundle_title(company, titles, rolling) if len(set(titles)) > 1 else titles[0],
        "employmentTypes": [t for t in EMPLOYMENT_ORDER if t in types],
        "positions": positions,
        "tags": tags,
        "isRolling": rolling,
    }
    if not rolling:
        merged["startAt"] = min(p["startAt"] for p in members)
        merged["endAt"] = max(p["endAt"] for p in dated)
    return merged


def _groups(con):
    """중복 묶기 결과. collector.run이 끝날 때 다시 만들므로 API는 읽기만 한다.
    표가 아예 없을 때만 만든다. 수집 중 새로 들어온 공고는 다음 묶기 전까지 단독으로 둔다."""
    has = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='posting_groups'").fetchone()
    if not has:
        dedup.build(con)
    return dict(con.execute("SELECT posting_id, group_id FROM posting_groups").fetchall())


def _fill_company_types(items):
    """같은 회사의 다른 공고가 기업형태를 알려 주면(잡알리오·그룹 사이트·고용24 기업형태 검색) 그 형태를 쓴다.
    고용24 IT 검색어로 받은 공고에는 기업형태가 없어서 대기업 계열사도 기타기업으로 보이던 문제."""
    known = {}
    for p in items:
        if p["companyType"] != "기타기업":
            known.setdefault(orgmap.key(p["companyName"]), p["companyType"])
    for p in items:
        if p["companyType"] == "기타기업":
            p["companyType"] = known.get(orgmap.key(p["companyName"]), "기타기업")


def list_job_postings(con: sqlite3.Connection, since: date | None = None, until: date | None = None):
    """마감일이 since 이후(수시 공고는 마지막으로 보인 날 기준)이고 시작일이 until 이전인 공고. 중복은 한 건으로 합친다."""
    since = since or date.today() - timedelta(days=60)
    rows = con.execute(
        "SELECT id, source, source_id, title, org, url, provider, posted_date, due_date, raw, first_seen, last_seen"
        " FROM postings"
    ).fetchall()
    group_of = _groups(con)
    groups = defaultdict(list)
    for r in rows:
        groups[group_of.get(r[0], -r[0])].append(r)
    items = []
    for members in groups.values():
        p, last_seen = merge_group(members)
        if p is None:
            continue
        start = date.fromisoformat(p["startAt"][:10])
        # 수시 공고는 마감일이 없으니 최근 수집에서 아직 보였는지로 판단한다
        end = _date(last_seen) if p["isRolling"] else date.fromisoformat(p["endAt"][:10])
        if (end and end < since) or (until and start > until):
            continue
        items.append(p)
    _fill_company_types(items)
    items = bundle(items)
    items.sort(key=lambda p: (p["startAt"], p["companyName"]))
    return items
