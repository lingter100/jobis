"""현대자동차 채용 (talent.hyundai.com).

/apply/applyList.hc 페이지가 스스로 GET /api/rec/AP-HM-FO-02700?page=N&pageblock=10 을 호출해
10건씩 받아온다(data.listCnt = 진행 중 총계). 사이트의 '다음' 페이지 버튼(a.next__page)을 눌러가며
페이지가 받는 응답만 capture()로 모은다. API 를 직접 부르지 않는다.
"""
import math
import re

from . import base

SITE = {
    "key": "hyundai",
    "name": "현대자동차",
    "home": "https://talent.hyundai.com",
    "notes": "/apply/applyList.hc 에서 '다음' 버튼을 눌러가며 페이지가 받는 AP-HM-FO-02700(JSON, 10건/쪽) 응답 캡처",
}

LIST_URL = "https://talent.hyundai.com/apply/applyList.hc"
DETAIL = "https://talent.hyundai.com/apply/applyView.hc?recuYy={}&recuType={}&recuCls={}"
API_PAT = r"/api/rec/AP-HM-FO-02700\?"
LOGO_ORG = {"현대": "현대자동차"}


def _date(s):
    m = re.match(r"(\d{4})(\d{2})(\d{2})", s or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def _pageno(url):
    m = re.search(r"[?&]page=(\d+)", url)
    return int(m.group(1)) if m else None


def collect(page):
    pages = {}  # page no -> list
    expected = None
    with base.capture(page, API_PAT, "GET") as got:
        base.goto(page, LIST_URL)
        base.wait_for(page, lambda: bool(got), 20)
        if not got:
            raise RuntimeError("현대: 목록 응답(AP-HM-FO-02700)을 받지 못함")

        def absorb():
            nonlocal expected
            for g in got:
                d = (g["json"] or {}).get("data") or {}
                if "list" in d:
                    pages[_pageno(g["url"])] = d["list"]
                    if d.get("listCnt") is not None:
                        expected = int(d["listCnt"])
        absorb()
        per = len(pages.get(1) or []) or 10
        total_pages = math.ceil((expected or 0) / per) if expected else 1
        for n in range(2, total_pages + 1):
            nxt = page.locator("a.next__page").first
            if nxt.count() == 0:
                raise RuntimeError(f"현대: {n}쪽으로 넘길 '다음' 버튼이 없음")
            before = len(got)
            base.throttle(LIST_URL)
            nxt.click()
            if not base.wait_for(page, lambda: len(got) > before and _pageno(got[-1]["url"]) == n, 20):
                raise RuntimeError(f"현대: {n}쪽 응답을 받지 못함")
            page.wait_for_timeout(500)
            absorb()

    items, seen = [], set()
    for n in sorted(k for k in pages if k is not None):
        for x in pages[n]:
            nid = f"{x.get('recuYy')}-{x.get('recuType')}-{x.get('recuCls')}"
            if nid in seen:
                continue
            seen.add(nid)
            items.append({
                "id": nid,
                "title": (x.get("recuNoticeNm") or "").strip(),
                "org": LOGO_ORG.get(x.get("logoNm"), x.get("logoNm")) or "현대자동차",
                "url": DETAIL.format(x.get("recuYy"), x.get("recuType"), x.get("recuCls")),
                "posted": _date(x.get("applyStartDt") or x.get("appDispStDt")),
                "due": _date(x.get("applyEndDt") or x.get("appDispEdDt")),
                "raw": x,
            })
    if not items:
        raise RuntimeError("현대: 목록이 비어 있음")
    if expected is not None and len(items) < expected:
        raise RuntimeError(f"현대: 수집 {len(items)} < 표시 총계 {expected}")
    return {"items": items, "expected": expected}
