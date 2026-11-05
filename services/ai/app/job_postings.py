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
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta

from collector import career, dedup, orgmap
from collector.sources import work24

# 같은 공고가 여러 출처에 있을 때 남길 순서 (구조화된 정보가 많은 출처가 앞)
SOURCE_PRIORITY = ["alio_api", "alio_gap", "group", "work24_gongchae", "recruiter", "greeting", "careerlink",
                   "applyin", "rallit", "demoday", "work24", "alio_web"]
SOURCE_LABEL = {"alio_api": "잡알리오", "alio_gap": "잡알리오", "alio_web": "잡알리오", "work24": "고용24",
                "work24_gongchae": "고용24 공채속보", "rallit": "랠릿", "demoday": "데모데이", "recruiter": "회사 채용 사이트",
                "greeting": "회사 채용 사이트", "careerlink": "회사 채용 사이트", "applyin": "회사 채용 사이트"}

# 그룹 채용 사이트 중 공공기관 (그룹으로 묶지 않는다)
PUBLIC_GROUPS = {"bok", "fss", "krx"}
# 회사 채용 사이트를 그룹 플러그인으로 받지만 대기업집단이 아닌 회사 (외국계 자회사 등). 다른 출처가 알려 주면 그 분류를 쓴다
NON_GROUP_COMPANIES = {"woowahan", "line", "netmarble", "ncsoft", "daangn", "toss"}
# 공고별 주소가 없어 채용 첫 화면만 주는 출처 (HD현대 채용 사이트는 단일 페이지 앱)
GENERIC_URL_SOURCES = {"group:hd"}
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
                 r"(?<![A-Za-z])DBA(?![A-Za-z])|데이터베이스|프로그래|Developer|Engineer|Software|Backend|Frontend|Java|Python|React|"
                 r"데이터\s*센터|(?<![A-Za-z])(SAP|ERP)(?![A-Za-z])|시스템\s*(개발|운영|엔지니어)")),
    # EXP-0040: 단서가 없으면 경영·사무로 떨어지던 제품·제어·하드웨어 개발을 연구개발로 ("사업개발"·"점포개발"·"도시개발" 제외)
    ("연구개발·설계", (r"연구|(?<![A-Za-z])R&D(?![A-Za-z])|설계|회로|반도체|공정\s*개발|선행\s*개발|제품\s*개발|개발\s*팀|제어|"
                   r"(?<![A-Za-z])(PLC|CAD|CATIA)(?![A-Za-z])|로보틱스|기구\s*개발|펌웨어|임베디드|하드웨어|전력\s*전자")),
    ("금융", r"금융|은행|증권|보험|자산\s*운용|투자|리스크|여신|수신|펀드|카드"),
    ("디자인", (r"디자인|디자이너|(?<![A-Za-z])UX(?![A-Za-z])|(?<![A-Za-z])UI(?![A-Za-z])|(?<![A-Za-z])BX(?![A-Za-z])|그래픽|"
              r"아티스트|원화|캐릭터|컨셉\s*아트|일러스트|웹툰")),
    ("마케팅·광고·홍보", r"마케팅|마케터|광고|홍보|브랜드|(?<![A-Za-z])PR(?![A-Za-z])|커뮤니케이션|콘텐츠\s*기획"),
    ("미디어", r"미디어|방송|기자|(?<![A-Za-z])PD(?![A-Za-z])|영상|편집|아나운서|출판|애니메이(터|션)|(?<![A-Za-z])VFX(?![A-Za-z])"),
    ("영업·고객상담", (r"영업|세일즈|(?<![A-Za-z])Sales(?![A-Za-z])|고객\s*(상담|지원|서비스|센터)|상담원|(?<![A-Za-z])CS(?![A-Za-z])|"
                   r"(?<![A-Za-z])(MR|OTC|ETC|Account\s*Manager)(?![A-Za-z])")),
    ("무역·유통", (r"무역|유통|물류|구매|(?<![A-Za-z])MD(?![A-Za-z])|머천다이저|(?<![A-Za-z])SCM(?![A-Za-z])|수출|수입|매장|"
               r"바이어|(?<![A-Za-z])Buyer(?![A-Za-z])|피킹|패킹|입출고|창고|로지스틱스|점포\s*개발")),
    ("생산·제조", r"생산|제조|품질|설비|기능직|현장\s*직|정비|조립|기술직|공정|공장"),
    ("건설", r"건설|건축|토목|플랜트|시공|안전\s*관리|전기\s*(기사|직)|기계\s*직|공무(?!\s*직|원)|현장\s*(소장|관리)"),
    # EXP-0040: 시설·청소·돌봄·배송·상담 등 현장 서비스직도 경영·사무가 아니라 전문·특수직으로
    ("전문·특수직", (r"의사|간호|약사|변호사|회계사|세무사|노무사|연구원\s*\(박사\)|교사|강사|사서|임상|보건|의료|운전|경비|조리|"
                 r"시설\s*(관리|운영)|미화|청소|택배|배송|주방|영양사|요양|돌봄|사회\s*복지|상담사|보육|식음료|바리스타|안전\s*요원")),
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
REGULAR = re.compile(r"(?<!비)정규직|무기\s*계약직|공무직")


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
        key = source.split(":")[1]
        if key in NON_GROUP_COMPANIES:
            return "기타기업"
        return "공기업" if key in PUBLIC_GROUPS else "대기업"
    if s == "work24_gongchae":
        return COMPANY_SIZE.get((provider or "").strip(), "기타기업")
    # 고용24 기업형태 검색에서 받은 공고는 고용24가 매긴 형태를 쓴다
    return COMPANY_SIZE.get(raw.get("enterprise") or "", "기타기업")


def category_hints(raw):
    hints = []
    for key in CATEGORY_FIELDS:
        v = raw.get(key)
        if isinstance(v, list):
            hints.extend(str(x) for x in v)
        elif v:
            hints.append(str(v))
    return " ".join(hints)


def category_of(title, raw):
    return category_match(title, raw)[0]


def category_match(title, raw):
    """직무명에서 가장 뒤에 나온 분야 단서를 고른다(EXP-0041). 한국어 직무명은 실제 직무가 끝에 온다
    ("네이버 데이터센터 미화 직원", "IT센터 구내식당 조리보조원"). 끝 위치가 같으면 규칙 순서, 직무명에 단서가 없으면
    원문 분류 칸을 규칙 순서로 본다. (분야, 단서로 정했는지) — 단서가 없으면 기본값과 False."""
    best = None
    for order, (name, pattern) in enumerate(CATEGORY_PATTERNS):
        for m in pattern.finditer(title or ""):
            key = (m.end(), -order)
            if best is None or key > best[0]:
                best = (key, name)
    if best:
        return best[1], True
    hints = category_hints(raw)
    for name, pattern in CATEGORY_PATTERNS:
        if pattern.search(hints):
            return name, True
    return DEFAULT_CATEGORY, False


def category_from_sentences(sentences):
    """자격요건·우대사항 문장에서 분야 단서가 가장 많은 분야(문장마다 분야당 1번). 단서가 없으면 None (EXP-0042)."""
    counts = Counter(name for sentence in sentences for name, pattern in CATEGORY_PATTERNS if pattern.search(sentence))
    return counts.most_common(1)[0][0] if counts else None


def employment_types(source, raw_text, title, raw):
    sets = career.of_posting(source, raw_text, title)
    out = []
    if career.N in sets:
        out.append("신입")
    if career.C in sets:
        out.append("경력")
    fields = [raw.get(key) for key in ("recrutSeNm", "hireTypeNmLst", "employmentType", "employmentTypeName", "hireType", "empTpNm")]
    text = " ".join([title or "", *[str(value) for value in fields if value]])
    codes = set(re.findall(r"[A-Z_]+", text))
    if REGULAR.search(re.sub(r"정규직\s*전환(?:형|가능|기회|검토)?", "", text)) or "FULL_TIME" in codes:
        out.append("정규직")
    if INTERN.search(text) or codes & {"INTERN", "INTERN_SHIP", "INTERNSHIP"}:
        out.append("인턴")
    if CONTRACT.search(re.sub(r"무기\s*계약직", "", text)) or codes & {"CONTRACTOR", "TEMPORARY", "CONTRACT"}:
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


def _iso(d, end=False, time=None):
    """마감 시각을 알면 그 시각, 모르면 그날 끝(23:59:59)."""
    if time:
        return f"{d.isoformat()}T{time}:00+09:00"
    return f"{d.isoformat()}T{'23:59:59' if end else '00:00:00'}+09:00"


DATETIME = re.compile(r"(\d{4})[-.](\d{2})[-.](\d{2})[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|\+00:00)?")


def due_time(raw, due):
    """출처 원본 데이터에서 마감일과 같은 날의 시각("17:00")을 찾는다. 사이트마다 칸 이름이 달라 값 모양으로 찾는다.
    00:00은 '날짜만'인 경우가 많아 쓰지 않는다. 세계 표준시(Z)는 한국 시각으로 바꾼다."""
    if not due:
        return None
    found = []
    for value in raw.values():
        if not isinstance(value, str):
            continue
        for m in DATETIME.finditer(value):
            y, mo, d, h, mi, utc = m.groups()
            when = datetime(int(y), int(mo), int(d), int(h), int(mi))
            if utc:
                when += timedelta(hours=9)
            if when.date() == due and (when.hour, when.minute) != (0, 0):
                found.append(when.strftime("%H:%M"))
    return max(found) if found else None


def to_job_posting(row):
    """postings 표 한 줄 → JobPosting(dict). 날짜가 전혀 없으면 None."""
    row_id, source, source_id, title, org, url, provider, posted, due, raw_text, first_seen, _ = row
    raw = _raw(raw_text)
    from collector.posting_metadata import original_apply_url
    from collector.application_resolver import destination, stored
    resolution = stored(raw)
    url = destination(raw,original_apply_url(source,raw) or url)
    from collector.application_links import reviewed_closed, reviewed_url
    url = reviewed_url(f"{source}-{source_id}-1",clean_company(org or provider),url)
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
    category, matched = category_match(title, raw)
    end_time = due_time(raw, end)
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
    if raw.get("closedEarly"):
        tags.append(CLOSED_EARLY)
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
            # 단서가 없어 기본값으로 둔 분류. 맞춤 추천이 공고 분석의 요건 문장으로 다시 정한다 (EXP-0042)
            **({} if matched else {"categoryGuessed": True}),
            "employmentType": _position_type(types),
            # 묶인 공고에서 필터가 직무 단위로 거를 수 있게 신입·경력처럼 여럿이면 모두 남긴다
            "employmentTypes": types,
            "applyUrl": url or "",
            "applicationClosed": bool(resolution and resolution.get("status")=="closed") or reviewed_closed(f"{source}-{source_id}-1",clean_company(org or provider)),
            "applicationLinkStatus": resolution.get("status") if resolution else "pending",
            "startAt": _iso(start),
            "endAt": _iso(end, end=True, time=end_time) if end else _iso(start, end=True),
            "isRolling": rolling,
            # 자소서 문항은 공고 한 건 조회 때 붙인다 (posting_questions)
            "questions": [],
            "firstSeenAt": _seen_iso(first_seen),
        }],
        "isRolling": rolling,
        "startAt": _iso(start),
        "endAt": _iso(end, end=True, time=end_time) if end else _iso(start, end=True),
        # 새 공고 판단: 우리가 처음 본 때(firstSeenAt)와 이 공고에 직무가 마지막으로 더해진 때(lastAddedAt)
        "firstSeenAt": _seen_iso(first_seen),
        "lastAddedAt": _seen_iso(first_seen),
        "writerCount": 0,
        "viewCount": 0,
        "bookmarkCount": 0,
        "homepageVisitCount": 0,
        "applyUrl": url or "",
        "tags": tags,
        # 그룹사 채용 사이트 공고면 그룹 키 (계열사를 그룹 하나로 묶는 데 쓴다)
        "groupKey": _group_key(source),
    }


def _seen_iso(first_seen):
    """수집기가 남긴 한국 시각 '2026-10-21T07:00:00' → ISO 8601(+09:00)."""
    return f"{(first_seen or '')[:19]}+09:00"


def is_new(posting, since):
    """since(날짜) 이후에 처음 보았거나 직무가 더해진 공고."""
    return posting["lastAddedAt"][:10] >= since.isoformat()


def _group_key(source):
    if _base_source(source) != "group":
        return None
    key = source.split(":")[1]
    return None if key in PUBLIC_GROUPS else key


def _priority(source):
    s = _base_source(source)
    return SOURCE_PRIORITY.index(s) if s in SOURCE_PRIORITY else len(SOURCE_PRIORITY)


EMPLOYMENT_ORDER = ["신입", "경력", "정규직", "인턴", "계약직"]


def _position_type(types):
    """직무 하나의 고용 형태. "체험형 청년인턴"처럼 신입 대상 인턴은 인턴으로 보인다."""
    if "인턴" in types:
        return "인턴"
    return next((t for t in EMPLOYMENT_ORDER if t in types), "")


def merge_group(rows):
    """같은 공고로 묶인 여러 출처의 행을 한 건으로 합친다. 대표는 정보가 많은 출처."""
    converted = [(r, to_job_posting(r)) for r in sorted(rows, key=lambda r: _priority(r[1]))]
    converted = [(r, p) for r, p in converted if p]
    if not converted:
        return None, None
    rep_row, rep = converted[0]
    if rep_row[1] in GENERIC_URL_SOURCES:
        # 대표 출처가 공고별 주소 없이 채용 첫 화면만 주면, 같은 공고의 다른 출처 주소(공고 상세)로 지원하게 한다
        specific = next((p["applyUrl"] for r, p in converted[1:] if r[1] not in GENERIC_URL_SOURCES and p["applyUrl"]), None)
        if specific:
            rep["applyUrl"] = rep["positions"][0]["applyUrl"] = specific
    # 같은 공고의 출처 중 실제 확인한 접수처가 있으면 대표 출처와 별개로 우선한다.
    direct = next((p for _,p in converted if p['positions'][0].get('applicationLinkStatus') in {'resolved','platform','located','closed'}),None)
    if direct:
        for field in ('applyUrl','applicationLinkStatus','applicationClosed'):
            if field in direct['positions'][0]:rep['positions'][0][field]=direct['positions'][0][field]
        rep['applyUrl']=direct['applyUrl']
    types = {t for _, p in converted for t in p["employmentTypes"]}
    rep["employmentTypes"] = [t for t in EMPLOYMENT_ORDER if t in types]
    rep["positions"][0].update(employmentType=_position_type(rep["employmentTypes"]),
                               employmentTypes=rep["employmentTypes"])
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
    # 다른 출처에서 먼저 본 공고는 새 공고가 아니다: 묶인 출처 중 가장 먼저 본 때
    seen = min(p["firstSeenAt"] for _, p in converted)
    rep.update(firstSeenAt=seen, lastAddedAt=seen)
    rep["positions"][0].update(startAt=rep["startAt"], endAt=rep["endAt"], isRolling=rep["isRolling"], firstSeenAt=seen)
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
    # 같은 회사가 출처마다 다르게 적힌 것("CJ대한통운"·"씨제이대한통운")은 한 회사다. 이름은 회사 채용 사이트 표기를 우선한다
    names = Counter(p["companyName"] for p in members)
    companies = sorted(names, key=lambda n: (not any(p.get("groupKey") and p["companyName"] == n for p in members),
                                             -names[n]))
    group_key = next((p["groupKey"] for p in members if p.get("groupKey")), None)
    # 계열사가 여럿이면 그룹 이름으로 보이고, 직무에는 계열사를 붙여 구분한다
    multi = group_key and len({orgmap.key(n) for n in companies}) > 1
    company = GROUP_NAMES.get(group_key, companies[0]) if multi else companies[0]
    positions, seen = [], set()
    for p in members:
        for pos in p["positions"]:
            if multi and p["companyName"] not in pos["name"]:
                pos = {**pos, "name": f"[{p['companyName']}] {pos['name']}"}
            # 같은 사이트에 번호만 다르게 다시 올린 같은 공고(이름·접수기간이 같음)는 한 번만 보인다
            key = (re.sub(r"\s+", "", pos["name"]), pos["startAt"][:10], pos["endAt"][:10])
            if key in seen:
                continue
            seen.add(key)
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
        # 회사 채용 한 건에 직무가 나중에 더해지면 lastAddedAt이 바뀐다 (새 직무 알림·NEW 표시용)
        "firstSeenAt": min(p["firstSeenAt"] for p in members),
        "lastAddedAt": max(p["lastAddedAt"] for p in members),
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


def _fill_company_types(items, rows=()):
    """같은 회사의 다른 공고가 기업형태를 알려 주면(잡알리오·그룹 사이트·고용24 기업형태 검색) 그 형태를 쓴다.
    고용24 IT 검색어로 받은 공고에는 기업형태가 없어서 대기업 계열사도 기타기업으로 보이던 문제.
    지난 공고까지 모두(rows) 근거로 써서, 지금 진행 중인 공고가 하나뿐인 회사도 분류한다."""
    known = {}
    for p in items:
        if p["companyType"] != "기타기업":
            known.setdefault(orgmap.key(p["companyName"]), p["companyType"])
    for r in rows:
        source, org, provider = r[1], r[4], r[6]
        kind = company_type(source, provider, _raw(r[9]))
        if kind != "기타기업" and org:
            known.setdefault(orgmap.key(clean_company(org)), kind)
    for p in items:
        if p["companyType"] == "기타기업":
            p["companyType"] = known.get(orgmap.key(p["companyName"]), "기타기업")


# 실행마다 전체 목록을 받는 출처. 여기서 사라진 공고는 회사가 마감 전에 내린 것이다.
# 고용24·데모데이는 새 공고만 받으므로 안 보였다고 내렸다고 볼 수 없다
ATS_SOURCES = ("recruiter", "greeting")
FULL_LIST_SOURCES = ("group:", "rallit", *ATS_SOURCES)
CLOSED_EARLY = "조기 마감"


def _close_vanished(con, rows):
    """마감일 전인데 출처의 마지막 정상 수집에서 보이지 않은 공고는 마지막으로 보인 날 마감으로 바꾼다.
    회사가 일찍 내린 공고가 마감일까지 열린 것처럼 보이면 사용자가 닫힌 지원 링크를 누르게 된다.
    출처 수집이 실패했으면(ok=0) 판단하지 않는다."""
    last_ok = {s: (r or "")[:10] for s, r in con.execute("SELECT source, last_run FROM source_health WHERE ok = 1")}
    # 회사 채용 사이트(recruiter·그리팅)는 회사마다 전체 목록을 받는다: 그 회사의 마지막 정상 확인 시각
    has_targets = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='watch_targets'").fetchone()
    host_ok = dict(con.execute("SELECT host, substr(last_checked, 1, 10) FROM watch_targets "
                               "WHERE last_error IS NULL AND last_checked IS NOT NULL").fetchall()) if has_targets else {}
    out = []
    for r in rows:
        source, due, last_seen = r[1], r[8], (r[11] or "")[:10]
        run = host_ok.get(r[6]) if source in ATS_SOURCES else last_ok.get(source)
        seen = last_seen.replace("-", "")
        if (run and due and source.startswith(FULL_LIST_SOURCES) and last_seen < run and due > seen):
            raw = _raw(r[9])
            raw["closedEarly"] = True
            r = (*r[:8], seen, json.dumps(raw, ensure_ascii=False), *r[10:])
        out.append(r)
    return out


def _relevant(row):
    """고용24 IT 검색어로 받았지만 제목에 검색어가 없는 공고(예전 '전체' 검색으로 들어온 조리사·관리소장 등)는 뺀다.
    기업형태 검색으로 받은 공고와 다른 출처 공고는 그대로 둔다."""
    if row[1] != "work24" or _raw(row[9]).get("enterprise"):
        return True
    return work24.title_matches(row[3])


def list_job_postings(con: sqlite3.Connection, since: date | None = None, until: date | None = None):
    """마감일이 since 이후(수시 공고는 마지막으로 보인 날 기준)이고 시작일이 until 이전인 공고. 중복은 한 건으로 합친다."""
    since = since or date.today() - timedelta(days=60)
    rows = con.execute(
        "SELECT id, source, source_id, title, org, url, provider, posted_date, due_date, raw, first_seen, last_seen"
        " FROM postings"
    ).fetchall()
    rows = _close_vanished(con, [r for r in rows if _relevant(r)])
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
    _fill_company_types(items, rows)
    _count_questions(con, items)
    items = bundle(items)
    from collector import employer_homepages
    search_labels = employer_homepages.posting_search_labels(con)
    for p in items:
        p["questionCount"] = sum(pos["questionCount"] for pos in p["positions"])
        aliases = search_labels.get(employer_homepages.key(p["companyName"]))
        if aliases:
            p["companySearchNames"] = aliases
    items.sort(key=lambda p: (p["startAt"], p["companyName"]))
    from collector import company_logos
    company_logos.attach(con, items)
    return items


def _count_questions(con, items):
    """목록에서도 '자소서 N문항'을 보일 수 있게 직무마다 문항 수를 붙인다 (문항 글은 공고 한 건 조회에만)."""
    has = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='posting_questions'").fetchone()
    counts = dict(con.execute("SELECT posting_id, json_array_length(questions) FROM posting_questions").fetchall()) if has else {}
    for p in items:
        for pos in p["positions"]:
            pos["questionCount"] = counts.get(pos["rowId"], 0)
