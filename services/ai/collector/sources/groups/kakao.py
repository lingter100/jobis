"""카카오 채용 (careers.kakao.com) — 카카오 + 관계사(카카오페이·카카오모빌리티 등) 공고.

목록 화면 /jobs?part=<직군>&company=ALL&page=N 을 열면 페이지가 스스로 /public/api/job-list 를 호출한다.
직군(part)은 비워 둘 수 없어(빈 값이면 TECHNOLOGY로 바뀜) 네 직군을 각각 열고, 응답의 totalPage 만큼
페이지 화면을 넘기며 페이지가 받은 응답만 capture()로 읽는다. API 직접 호출 없음.
표시 총계 = 응답 jobTypeCountDtoList(화면 탭 '테크 n / 서비스비즈 n ...' 숫자)의 합.
"""
from . import base

SITE = {
    "key": "kakao",
    "name": "카카오",
    "home": "https://careers.kakao.com/jobs",
    "notes": "직군 탭×페이지 화면을 열어 페이지가 받는 /public/api/job-list 응답을 읽음 (company=ALL, 관계사 포함)",
}

LIST = "https://careers.kakao.com/jobs?skillSet=&part={part}&company=ALL&employeeType=&keyword=&page={page}"
DETAIL = "https://careers.kakao.com/jobs/{}"
PARTS_FALLBACK = ["TECHNOLOGY", "BUSINESS_SERVICES", "DESIGN", "STAFF"]


def _d(s):
    return s[:10] if s and len(s) >= 10 and s[4] == "-" else None


def _open(page, part, n):
    url = LIST.format(part=part, page=n)
    with base.capture(page, r"/public/api/job-list\?") as got:
        base.goto(page, url)
        base.wait_for(page, lambda: any(f"part={part}" in g["url"] and f"page={n}" in g["url"] for g in got), 15)
    hits = [g["json"] for g in got if f"part={part}" in g["url"] and f"page={n}" in g["url"]
            and isinstance(g["json"], dict) and "jobList" in g["json"]]
    if not hits:
        raise RuntimeError(f"kakao: {url} 에서 job-list 응답을 받지 못함")
    return hits[-1]


def collect(page):
    first = _open(page, PARTS_FALLBACK[0], 1)
    counts = {c["jobType"]: c["jobCount"] for c in first.get("jobTypeCountDtoList") or []}
    if not counts:
        raise RuntimeError("kakao: 직군별 공고 수(jobTypeCountDtoList)가 없음 — 응답 구조 변경 의심")
    expected = sum(counts.values())

    rows, by_part = {}, {}
    for part in counts:  # 응답에 나온 직군을 그대로 순회 (직군이 추가돼도 따라감)
        j = first if part == PARTS_FALLBACK[0] else _open(page, part, 1)
        got = list(j["jobList"])
        for n in range(2, (j.get("totalPage") or 1) + 1):
            got += _open(page, part, n)["jobList"]
        by_part[part] = len(got)
        if len(got) < counts[part]:
            raise RuntimeError(f"kakao: {part} 수집 {len(got)} < 표시 {counts[part]}")
        for x in got:
            rows.setdefault(x["realId"], x)

    items = [{
        "id": rid,
        "title": (x.get("jobOfferTitle") or "").strip(),
        "org": x.get("companyName") or "카카오",
        "url": DETAIL.format(rid),
        "posted": _d(x.get("regDate")),
        "due": _d(x.get("endDate")),  # 대부분 null = '영입종료시'
        "raw": x,
    } for rid, x in rows.items()]

    if not items:
        raise RuntimeError("kakao: 공고를 하나도 받지 못함")
    # 같은 공고가 두 직군에 동시에 걸리면 고유 건수가 합계보다 작을 수 있다 → 직군별 비교는 위에서 이미 통과.
    dup = sum(by_part.values()) - len(items)
    if len(items) + dup < expected:
        raise RuntimeError(f"kakao: 수집 {len(items)} < 표시 총계 {expected}")
    return {"items": items, "expected": expected - dup}
