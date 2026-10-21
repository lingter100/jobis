"""LG 그룹 채용 (LG Careers).

careers.lg.com/apply (SPA)가 스스로 POST api.careers.lg.com/rmk/search/retrieveJobNoticesList 를 호출해
게시 중 공고 전체(jobNoticeList + listCount)를 한 번에 받고, 화면에서만 10건씩 나눠 보여준다.
API 를 직접 부르지 않고 페이지가 받은 응답만 capture()로 읽는다.
"""
import re

from . import base

SITE = {
    "key": "lg",
    "name": "LG",
    "home": "https://careers.lg.com",
    "notes": "/apply 페이지가 받아오는 retrieveJobNoticesList(JSON, 전체 목록 한 번에) 응답 캡처",
}

LIST_URL = "https://careers.lg.com/apply"
DETAIL = "https://careers.lg.com/apply/detail?id={}"


def _date(s):
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{2})", s or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def collect(page):
    with base.capture(page, r"/rmk/search/retrieveJobNoticesList", "POST") as got:
        base.goto(page, LIST_URL)
        base.wait_for(page, lambda: bool(got), 20)
    if not got:
        raise RuntimeError("LG: retrieveJobNoticesList 응답을 받지 못함 (차단 또는 구조 변경 가능)")
    j = got[-1]["json"]
    d = j.get("data") or {}
    lst = d.get("jobNoticeList")
    if j.get("status") != "S" or lst is None:
        raise RuntimeError(f"LG: 목록 응답 이상 {str(j)[:200]}")
    expected = d.get("listCount")
    m = re.search(r"전체\s*([\d,]+)\s*건", page.inner_text("body"))
    if m:
        shown = int(m.group(1).replace(",", ""))
        expected = max(expected or 0, shown)
    items, seen = [], set()
    for x in lst:
        nid = str(x.get("jobNoticeId") or "")
        if not nid or nid in seen:
            continue
        seen.add(nid)
        items.append({
            "id": nid,
            "title": re.sub(r"\s+", " ", x.get("jobNoticeName") or "").strip(),
            "org": x.get("companyName"),
            "url": DETAIL.format(nid),
            "posted": None,  # 목록 응답에 게시 시작일 없음
            "due": _date(x.get("recEndDateTime")),
            "raw": x,
        })
    if not items:
        raise RuntimeError("LG: 목록이 비어 있음")
    if expected is not None and len(items) < expected:
        raise RuntimeError(f"LG: 수집 {len(items)} < 표시 총계 {expected}")
    return {"items": items, "expected": expected}
