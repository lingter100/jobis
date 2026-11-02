"""v4 항목 경계·명시적 누락 검사. 값을 보충하지 않는 보수적인 검수 장치다.

전체 의미 정확도 보증이 아니다. 본문에서 확인 가능한 단서만 검사하고, 직무가
여럿이면 전체 누락만 찾는다. 다른 직무에 조건을 복제하거나 법정 혜택을 추정하지 않는다.
"""

import re

VERSION = "conditions-v6"
AUDITED_PROMPTS = ("teacher-v4.1-work-conditions", "teacher-v4.2-work-conditions", "teacher-v4.3-work-conditions",
                   "teacher-v4.4-work-conditions")
AUDITED_POSTPROCESS = ("v4.1", "v4.2", "v4.3", "v4.4", "v4.5")
FIELDS = ("salary", "work_hours", "insurance", "severance", "benefits", "duties")
RETIREMENT = r"퇴직\s*(?:연금|금)"
INSURANCE = r"(?:4\s*대\s*보험|국민\s*연금|고용\s*보험|건강\s*보험|산재\s*보험)"
BENEFITS = (
    r"연차|반차|월차|육아\s*휴직|(?:경조|출산|육아|하계|여름|유급)\s*휴가|건강\s*검진|의료비|"
    r"중식|석식|조식|점심\s*식사|식대|기숙사|숙소|통근\s*버스|교통비|학자금|워크[숍샵]|체육\s*대회|"
    r"흡연\s*공간|(?:노동절|근로자의\s*날)\s*휴무|특근\s*수당|수평적\s*(?:조직\s*)?문화"
)
ANCHORS = {"severance": RETIREMENT, "insurance": INSURANCE, "benefits": BENEFITS,
           "work_hours": r"주\s*\d+\s*일(?:제)?"}
# 상품을 다루는 직무를 근로자의 혜택으로 읽지 않는다.
ACTIVITY = re.compile(r"(?:상품|판매|영업|설계|운용|고객|상담|심사|청구|업무|경력|자격|관리|개발)")
EXCLUDED = re.compile(r"담당\s*업무|주요\s*업무|자격\s*요건|지원\s*자격|우대\s*사항|기업\s*소개|회사\s*소개")
CONDITIONS = re.compile(r"복리\s*후생|복지|혜택|근무\s*조건|근로\s*조건|급여|임금|사회\s*보험|퇴직금")
RECRUITMENT = re.compile(r"전형\s*(?:절차|방법)|채용\s*(?:절차|전형)")
OTHER = re.compile(r"전형\s*(?:절차|방법)|접수\s*방법|지원\s*방법|유의\s*사항|모집\s*분야|채용\s*(?:절차|전형)")
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
NEGATIVE = re.compile(r"미제공|미지급|불가|불포함|제외|없음|별도")
DUTY_HEADING = re.compile(r"^(?:담당\s*업무|주요\s*업무|직무\s*내용)$")
DUTY_ACTION = re.compile(r"기획|개발|관리|분석|파악|조율|협업|소통|검증|확인|지원|수행|대응|작성|보수|운영|전개|유지|수립|반영")
DATA_DUTY = re.compile(r"데이터\s*마이닝|(?:[Ff]eature|특성|(?:핵심\s*)?변수)(?:\s*\([^)]*\))?\s*추출")
HEALTH_CHECK = re.compile(r"건강\s*검진")
SCREENING = re.compile(r"신원\s*(?:조사|조회)|적\s*/\s*부|적격\s*/\s*부적격|채용\s*(?:건강\s*검진|신체\s*검사)")
HEALTH_BENEFIT = re.compile(r"지원(?!\s*자)|제공|검진비|무료|매년|정기|유급\s*휴가|연\s*\d+\s*회")
WORK_SCHEDULE = re.compile(r"주\s*\d+\s*일(?:제)?")
ALLOWANCE = re.compile(
    r"(?:특근|휴일|야근|연장(?:근로)?|직책|근속|자격|성과)\s*수당.*(?:지급|지원|제공)|명절\s*상여금"
)
REQUIREMENT_HEADINGS = {"자격요건", "지원자격", "지원요건", "기본자격요건", "필수자격요건", "공통자격요건"}
SECTION_BOUNDARY = re.compile(
    r"^(?:우대사항|주요업무|담당업무|업무내용|근무조건|근로조건|복리후생|복지및혜택|"
    r"전형절차|지원방법|접수기간|접수방법|채용절차|회사소개|기업소개|기업정보|유의사항|모집분야)"
)


def _without_arrow_marker(value):
    # 문장 앞 목록 표시는 근거의 내용이 아니다. 숫자 앞 부등호는 보존한다.
    return re.sub(r"^[>＞]\s*(?=[A-Za-z가-힣])", "", value)


def _requirement_intro(value):
    """자격요건 구역의 독립 안내 문구만 제외하고 실제 조건이 섞이면 보존한다."""
    value = value.strip(" \"'“”‘’[]")
    if re.search(r"\d|경력|학력|이상|이하|자격|기술|경험|역량|보유|필수|가능|능력|전공|졸업|어학|개발|데이터", value):
        return False
    return bool(re.fullmatch(
        r"(?:이런|이러한)\s*분(?:들)?(?:을\s*찾(?:아요|습니다|고\s*있(?:어요|습니다))|"
        r"이라면\s+(?:목표|성과|성장|성공)[가-힣\s]{0,60}같(?:아요|습니다))[.!]?", value,
    ))


def _anchor_section(line, section):
    if len(line) <= 45 and not re.search(r"[.,。]", line):
        if EXCLUDED.search(line):
            return "excluded"
        if CONDITIONS.search(line):
            return "conditions"
        if OTHER.search(line):
            return "recruitment" if RECRUITMENT.search(line) else ""
    return section


def _screening_health_line(line, section):
    return bool(HEALTH_CHECK.search(line) and not HEALTH_BENEFIT.search(line)
                and (section == "recruitment" or SCREENING.search(line)))


def _health_lines(text):
    section = ""
    for line in text.splitlines():
        line = line.strip()
        section = _anchor_section(line, section)
        if HEALTH_CHECK.search(line):
            yield normalize(line), _screening_health_line(line, section)


def _only_screening_quotes(quotes, health_lines):
    """모든 인용 출처가 명시적 채용검진일 때만 복지 오분류로 판정한다."""
    if not quotes:
        return False
    for quote in quotes:
        normalized = normalize(quote)
        matches = [screening for line, screening in health_lines if normalized in line or line in normalized]
        if not matches or not all(matches):
            return False
    return True


def is_employer_allowance(value):
    """지원자의 능력이 아닌 명시적 수당 지급 문구만 판별한다."""
    return bool(ALLOWANCE.search(value)) and not re.search(r"경력|우대|경험|보유자|가능자|업무|지식", value)


def is_explicit_preference(value):
    """혼합 필수 조건을 제외하고 '우대'로 끝나는 단일 지원자 우대 조항만 판별한다."""
    return bool(re.search(r"\S.*우대[.!。]?$", value.strip())) and not re.search(
        r"[,;\n\r]|필수|자격요건|지원자격|이상|이하|최소|최대|반드시|요구|충족|"
        r"\brequired\b|\bmust\b|\bmandatory\b|\([^)]*우대[^)]*\)", value, re.IGNORECASE,
    )


def _address_line(value):
    """연락처나 시간의 영문·숫자를 주소로 취급하지 않는다."""
    if "@" in value or re.search(r"https?://", value, re.IGNORECASE):
        return False
    if re.search(r"[가-힣\d]+(?:로|길)\s*\d|[가-힣]+(?:동|리|읍|면)\s+\d", value):
        return True
    return bool(re.search(r"\d", value) and re.search(
        r"\b(?:road|rd|street|st|avenue|ave|boulevard|blvd|drive|dr|lane|ln|way|highway|hwy|km)\b|\bul\.",
        value, re.IGNORECASE,
    ))


def _short_clauses(value):
    """300자 생성 제한 안의 실제 연속 구절로 안내하되 의미를 추가하지 않는다."""
    while len(value) > 280:
        boundaries = list(re.finditer(r"\s+|[,;.!?]", value[:280]))
        end = boundaries[-1].end() if boundaries else 280
        part = value[:end].strip()
        if part:
            yield part
        value = value[end:].strip()
    if value:
        yield value


def _covered_source_clause(clause, values, text):
    """모델이 선택한 실제 원문 구절들의 빈틈없는 합만 전체 필수 조항의 보존으로 인정한다."""
    expected = normalize(clause)
    if any(expected in value for value in values):
        return True
    source = normalize(text)
    intervals = sorted((match.start(), match.end()) for value in values if value
                       for match in re.finditer(re.escape(value), source))
    for occurrence in re.finditer(re.escape(expected), source):
        cursor = occurrence.start()
        for start, end in intervals:
            if end <= cursor:
                continue
            if start > cursor:
                break
            cursor = end
            if cursor >= occurrence.end():
                return True
    return False


def explicit_source_facts(text):
    """명시적 제목 안의 필수 조항·전체 주소만 원문 구절과 행 번호로 반환한다.

    원문의 첫 요약 영역은 자격요건으로 취급하지 않는다. 우대 조항·그룹 제목은
    제외하며, 이 결과를 어느 직무에 배정할지는 판단하지 않는다.
    """
    section = ""
    for line_no, raw in enumerate(text.splitlines(), 1):
        line = re.sub(r"^[\s•ㆍ·*\-📋🏠🎁🚀🛎️]+", "", raw).strip()
        line = _without_arrow_marker(line)
        if not line:
            continue
        if re.search(r"이 포지션을 찾고|추천\s*공고", line):
            break
        title = re.sub(r"[\s\[\]():：]", "", line)
        if title in REQUIREMENT_HEADINGS or (
            title.startswith("자격요건") and title.endswith("기본자격요건")
        ):
            section = "requirements"
            continue
        if SECTION_BOUNDARY.match(title):
            section = ""
        location = re.match(r"^(?:근무\s*(?:지역|장소|주소)|근무지)(?:\s*[:：]\s*|\s+|$)(.*)$", line)
        location_heading = location and (
            not location[1].strip() or _address_line(location[1])
            or re.match(r"^\d+[).]\s*.*(?:본사|법인|지사|사업장)", location[1])
        )
        if location_heading:
            section = "location"
            line = location[1].strip()
        elif section == "location" and re.match(
            r"^(?:고용형태|근무형태|근무시간|근로시간|급여|임금|경력|학력|지원마감|기술스택|"
            r"지원하기|접수마감|문의|연락처|이메일|전화번호)", title
        ):
            section = ""
        # 근무지 목록의 법인명·국가명만으로 실제 주소를 대체하지 못하게 한다.
        # 지도 축척(100m), 회사명, 일반 설명은 주소 단서로 강제하지 않는다.
        if section == "location" and _address_line(line):
            yield "location", line, line_no
        if section != "requirements":
            continue
        if _requirement_intro(line):
            continue
        for clause in re.split(r"[*•ㆍ]", line):
            clause = clause.strip(" -[]")
            if not clause or clause.endswith((":", "：")) or re.fullmatch(r"\([^)]*\)", clause):
                continue
            # 괄호 속 우대 조건은 필수 조건으로 복제하지 않는다. 남는 내용은 실제 연속 구절이다.
            spans = re.split(r"\([^)]*우대[^)]*\)", clause)
            for part in spans:
                part = part.strip()
                if not part:
                    continue
                if re.search(r"우대|가점", part):
                    # 'Java, Kotlin 우대'에서 Java를 임의로 필수화하지 않는다.
                    parts = [p.strip() for p in re.split(r"[,;]", part)
                             if re.search(r"필수|\brequired\b|\bmandatory\b|\bmust\b", p, re.IGNORECASE)
                             and not re.search(r"우대|가점", p)]
                else:
                    parts = [part]
                for required in parts:
                    for fragment in _short_clauses(required):
                        yield "requirements", fragment, line_no


def normalize(text):
    return re.sub(r"\s+", "", text)


def facts(job, key):
    value = job[key]
    return value if isinstance(value, list) else [value]


def _values(label, key):
    return [f["value"] for job in label["jobs"] for f in facts(job, key) if f["state"] == "known"]


def _control_paths(node, path=""):
    if isinstance(node, dict):
        if "state" in node and isinstance(node.get("value"), str) and CONTROL.search(node["value"]):
            yield "control:" + path
        for key, child in node.items():
            yield from _control_paths(child, f"{path}.{key}" if path else key)
    elif isinstance(node, list):
        for i, child in enumerate(node):
            yield from _control_paths(child, f"{path}[{i}]")


def source_anchors(text):
    """고정 단서의 본문 위치를 반환한다. 목록 메타데이터·이미지 내용을 추정하지 않는다."""
    section = ""
    duty_section = False
    for line_no, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        stripped = re.sub(r"^[\s\[\]():：*•·\-📋]+|[\s\[\]():：]+$", "", _without_arrow_marker(line))
        if DUTY_HEADING.fullmatch(stripped):
            duty_section = True
        elif len(line) <= 45 and (EXCLUDED.search(line) or CONDITIONS.search(line) or OTHER.search(line)):
            duty_section = False
        if duty_section and not DUTY_HEADING.fullmatch(stripped):
            for clause in re.split(r"[*•]|\u0001", line):
                marked_detail = bool(re.match(r"^(?:[>＞]\s*(?=[A-Za-z가-힣])|[-ㆍ]\s*)", clause.strip()))
                clause = re.sub(r"^(?:담당\s*업무\s*)?[-ㆍ\s]+", "", clause).strip()
                clause = _without_arrow_marker(clause)
                # 소속/직급 안내와 업무 묶음의 제목은 실제 수행 업무로 강제하지 않는다.
                if (clause and not clause.endswith((":", "："))
                        and ("*" in line or DUTY_ACTION.search(clause) or marked_detail and DATA_DUTY.search(clause))
                        and not re.search(r"부서\s*소속|직급으로|\d+\s*명|니다[.!。]?$", clause)):
                    yield "duties", clause, line_no
        # 번호가 붙은 실제 법인 근무지 목록에서 지역을 삭제한 축약을 막는다.
        branch = re.search(r"^\d+\)\s*([가-힣]{2,8})법인\s*\(", line)
        if branch and branch[1] not in ("해외", "현지", "국내", "당사", "해당"):
            yield "location", branch[1], line_no
        # 본문 말미의 명시적 가점도 우대 항목이다. 요건/업무 구역 이름에 가려 누락시키지 않는다.
        if re.search(r"우대|가점", line):
            for match in re.finditer(r"보훈|국가유공자|장애인", line):
                yield "preferred", match.group(), line_no
        # 짧은 제목은 이후 줄의 문맥으로만 사용한다. 실제 값은 아래 문구에서 찾는다.
        section = _anchor_section(line, section)
        if section == "excluded" or ACTIVITY.search(line):
            continue
        for field, pattern in ANCHORS.items():
            for match in re.finditer(pattern, line):
                if field == "benefits" and HEALTH_CHECK.fullmatch(match.group()) and _screening_health_line(line, section):
                    continue
                # 항목명만 있는 빈 표 칸은 조건이 기재된 것이 아니다.
                remainder = re.sub(r"[\s\[\]():：*•·\-]", "", line.replace(match.group(), "", 1))
                if not remainder and field not in ("insurance", "work_hours"):
                    continue
                yield field, match.group(), line_no


def audit(label, text):
    """검사 코드만 반환한다. 원문/값을 오류 메시지에 싣거나 label을 수정하지 않는다."""
    errors = list(_control_paths(label))
    evidence = {e["id"]: e for e in label["evidence"]}
    health_lines = list(_health_lines(text))
    for i, job in enumerate(label["jobs"]):
        for key in FIELDS:
            for j, fact in enumerate(facts(job, key)):
                if fact["state"] != "known":
                    continue
                value = fact["value"]
                path = f"jobs[{i}].{key}[{j}]"
                quotes = [evidence[ref]["quote"] for ref in fact["evidence_ids"] if ref in evidence
                          and evidence[ref].get("kind") == "text" and evidence[ref].get("verified") is True
                          and normalize(evidence[ref]["quote"]) in normalize(text)]
                supporting = [q for q in quotes if normalize(value) in normalize(q)]
                if not supporting:
                    errors.append("unsupported:" + path)
                for quote in supporting:
                    for clause in re.split(r"[,;\n]", quote):
                        if normalize(value) in normalize(clause) and any(
                            m.group() not in value for m in NEGATIVE.finditer(clause)
                        ):
                            errors.append("qualifier_lost:" + path)
                if key == "insurance" and re.search(RETIREMENT, value):
                    errors.append("classification.retirement:" + path)
                if key == "insurance" and HEALTH_CHECK.search(value) and not re.search(INSURANCE, value):
                    errors.append("classification.benefits:" + path)
                if key == "severance" and re.search(INSURANCE, value):
                    errors.append("classification.insurance:" + path)
                if key == "benefits" and re.search(RETIREMENT, value):
                    errors.append("classification.retirement:" + path)
                if key == "benefits" and re.search(INSURANCE, value):
                    errors.append("classification.insurance:" + path)
                if key == "benefits" and WORK_SCHEDULE.search(value):
                    errors.append("classification.work_hours:" + path)
                if key == "benefits" and HEALTH_CHECK.search(value) and _only_screening_quotes(supporting, health_lines):
                    errors.append("classification.recruitment_health_check:" + path)
        for j, fact in enumerate(job["preferred"]):
            if fact["state"] == "known" and is_employer_allowance(fact["value"]):
                errors.append(f"classification.benefits:jobs[{i}].preferred[{j}]")
        for j, fact in enumerate(job["requirements"]):
            if fact["state"] == "known" and is_explicit_preference(fact["value"]):
                errors.append(f"classification.preferred:jobs[{i}].requirements[{j}]")
        name = job["name"]
        if name["state"] == "known" and not any(
            ref in evidence and normalize(name["value"]) in normalize(evidence[ref]["quote"])
            for ref in name["evidence_ids"]
        ):
            errors.append(f"unsupported:jobs[{i}].name")
        requirements = " ".join(f["value"] for f in job["requirements"] if f["state"] == "known")
        if (job["career_level"]["state"] == "known" and job["career_level"]["value"] == "경력"
                and re.search(r"경력\s*무관|신입\s*지원\s*가능", requirements)):
            errors.append(f"classification.career:jobs[{i}].career_level")
    for key in ("start", "end"):
        if label[key]["raw"]["state"] != "known" and label[key]["precision"] != "unknown":
            errors.append("date_precision:" + key)
    values = {key: [normalize(v) for v in _values(label, key)] for key in (*ANCHORS, "preferred", "duties", "location")}
    for field, anchor, line_no in source_anchors(text):
        if not any(normalize(anchor) in value for value in values[field]):
            errors.append(f"missing:{field}:line{line_no}")
    # 명시적 주소·필수 조항은 단일 직무에서만 비교한다. 다중 직무 사이로 조건을 전파하지 않는다.
    if len(label["jobs"]) == 1:
        job = label["jobs"][0]
        strict_values = {key: [normalize(value) for value in _values(label, key)]
                         for key in ("requirements", "location")}
        for field, clause, line_no in explicit_source_facts(text):
            covered = (_covered_source_clause(clause, strict_values[field], text) if field == "requirements"
                       else any(normalize(clause) in value for value in strict_values[field]))
            if not covered:
                errors.append(f"missing:{field}:line{line_no}")
            if (field == "requirements" and re.search(r"경력\s*[:：]?\s*무관", clause)
                    and (job["career_level"]["state"] != "known" or job["career_level"]["value"] != "무관")):
                errors.append("classification.career:jobs[0].career_level")
    return list(dict.fromkeys(errors))


def require_valid(label, text):
    errors = audit(label, text)
    if errors:
        raise ValueError("semantic_validation:" + ";".join(errors[:12]))
