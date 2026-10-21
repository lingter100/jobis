"""한국은행 채용 (apply.bok.or.kr).

한국은행 채용 사이트는 www.bok.or.kr 이 아니라 별도 호스트 apply.bok.or.kr 이다(robots.txt 없음 = 제한 없음).
홈의 '진행중인 채용 > 더보기'(goRecruitList)가 폼 POST로 /recruit/recruitList.do 를 열고(GET은 405),
그 페이지의 IBSheet 그리드가 스스로 POST /recruit/recruitLst.do 를 호출해 JSON {"DATA":[...]} 를 받는다.
그 응답만 capture()로 읽는다. 표시 총계는 화면 "총 N건의 게시물이 있습니다." (응답의 TOTAL 은 항상 0이라 쓰지 않음).
한 화면 10건, 넘으면 페이지 링크(#goN)를 눌러 다음 응답을 받는다.
상세는 폼 POST(/recruit/recruitView.do, 경력은 /careerRecruit/careerRecruitView.do)뿐이라 GET 주소가 없다 → url은 채용 홈.
"""
import re

from ... import net
from . import base

SITE = {
    "key": "bok",
    "name": "한국은행",
    "home": "https://apply.bok.or.kr/",
    "notes": "채용 홈 → 채용공고 목록(폼 POST) 페이지가 받아오는 recruitLst.do(JSON) 응답 캡처, 화면 '총 N건'과 대조",
}

HOME = SITE["home"]
LIST_URL = "https://apply.bok.or.kr/recruit/recruitList.do"


def _d(s):
    s = (s or "").strip()
    return s[:10] if re.match(r"\d{4}-\d{2}-\d{2}", s) else None


def _total(page):
    m = re.search(r"총\s*([\d,]+)\s*건의 게시물", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    if not base.robots_ok(LIST_URL):
        raise net.Disallowed(f"bok: robots.txt가 {LIST_URL} 수집을 막음")
    base.goto(page, HOME)
    with base.capture(page, r"/recruit/recruitLst\.do", "POST") as got:
        base.throttle(LIST_URL)
        with page.expect_navigation(timeout=60000):
            page.evaluate("goRecruitList()")  # 사이트 자신의 '더보기' 동작(폼 POST)
        base.wait_for(page, lambda: bool(got), 20)
        if not got:
            raise RuntimeError("bok: recruitLst.do 목록 응답을 받지 못함")
        expected = _total(page)
        rows = list(got[-1]["json"].get("DATA") or [])
        pageno = 1
        while expected is not None and len(rows) < expected:
            pageno += 1
            link = page.query_selector(f'.pagination a[href="#go{pageno}"]')
            if not link:
                nxt = page.query_selector('.pagination a.next')
                if not nxt:
                    break
                n0 = len(got)
                base.throttle(LIST_URL)
                nxt.click()
                base.wait_for(page, lambda: len(got) > n0, 15)
                link = page.query_selector(f'.pagination a[href="#go{pageno}"]')
                if not link:
                    break
                if len(got) > n0:  # '다음 10개'가 곧바로 해당 페이지를 불러온 경우
                    rows += got[-1]["json"].get("DATA") or []
                    continue
            n0 = len(got)
            base.throttle(LIST_URL)
            link.click()
            if not base.wait_for(page, lambda: len(got) > n0, 15):
                break
            rows += got[-1]["json"].get("DATA") or []
    if expected is None:
        raise RuntimeError("bok: 화면 총계 '총 N건'을 찾지 못함")
    if expected == 0 and not rows:
        return {"items": [], "expected": 0}  # 화면이 명시적으로 '총 0건'을 표시
    items, seen = [], set()
    for x in rows:
        rid = str(x.get("recruitAdvertId") or "")
        if not rid or rid in seen:
            continue
        seen.add(rid)
        items.append({
            "id": rid,
            "title": (x.get("title") or "").strip(),
            "org": "한국은행",
            "url": HOME,  # 상세는 POST 전용(GET 405)
            "posted": _d(x.get("appRcptStartDate")) or _d(x.get("writeDate")),
            "due": _d(x.get("appRcptEndDate")),
            "raw": {k: v for k, v in x.items() if v is not None and not k.endswith("Cont")},
        })
    if not items:
        raise RuntimeError(f"bok: 표시 총계 {expected}인데 목록이 비어 있음")
    if len(items) < expected:
        raise RuntimeError(f"bok: 수집 {len(items)} < 표시 총계 {expected}")
    return {"items": items, "expected": expected}
