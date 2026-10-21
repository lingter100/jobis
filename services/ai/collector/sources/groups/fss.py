"""금융감독원 채용 (www.fss.or.kr/emp).

금감원 인재채용 사이트의 '지원서 작성' 목록(/emp/sport/sportWrt/list.do?menuNo=800013)이
현재 진행 중인 채용만 서버 렌더링 HTML로 보여준다("현재 N건의 채용이 진행중입니다.", 페이지당 여러 건, pageIndex GET 페이징).
채용공고 게시판(B0000358)은 지난 공고도 섞여 있어 쓰지 않는다. robots.txt 는 Yeti 에 대한 일부 경로만 막고
그 밖의 수집기는 제한하지 않는다.
"""
import re

from ... import net
from . import base

SITE = {
    "key": "fss",
    "name": "금융감독원",
    "home": "https://www.fss.or.kr/emp/main/main.do?menuNo=800000",
    "notes": "인재채용 '지원서 작성' 진행중 목록(HTML, pageIndex 페이징) 파싱, 화면 '현재 N건 진행중'과 대조",
}

ROOT = "https://www.fss.or.kr"
LIST_URL = ROOT + "/emp/sport/sportWrt/list.do?menuNo=800013&pageIndex={}"

JS_ROWS = """() => Array.from(document.querySelectorAll('.emp-list li a')).map(a => ({
  href: a.getAttribute('href'),
  title: (a.querySelector('.title')||{}).innerText || '',
  field: (a.querySelector('.field')||{}).innerText || '',
  date: (a.querySelector('.date')||{}).innerText || '',
  depart: (a.querySelector('.Depart')||{}).innerText || '',
  progress: (a.querySelector('.progress')||{}).innerText || ''
}))"""


def _dates(s):
    ds = re.findall(r"(\d{4})[-.]\s*(\d{1,2})[-.]\s*(\d{1,2})", s or "")
    ds = [f"{y}-{int(m):02d}-{int(d):02d}" for y, m, d in ds]
    return (ds[0] if ds else None), (ds[1] if len(ds) > 1 else None)


def collect(page):
    url = LIST_URL.format(1)
    if not base.robots_ok(url):
        raise net.Disallowed(f"fss: robots.txt가 {url} 수집을 막음")
    base.goto(page, url)
    body = page.inner_text("body")
    m = re.search(r"현재\s*([\d,]+)\s*건의 채용이\s*진행중", body)
    if not m:
        raise RuntimeError("fss: '현재 N건의 채용이 진행중' 문구를 찾지 못함 (페이지 구조 변경?)")
    expected = int(m.group(1).replace(",", ""))
    mp = re.search(r"\[\s*\d+\s*/\s*(\d+)\s*페이지", body)
    last = int(mp.group(1)) if mp else 1
    rows = page.evaluate(JS_ROWS)
    for n in range(2, last + 1):
        base.goto(page, LIST_URL.format(n))
        rows += page.evaluate(JS_ROWS)
    if expected == 0 and not rows:
        return {"items": [], "expected": 0}  # 화면이 명시적으로 '현재 0건의 채용이 진행중'
    items, seen = [], set()
    for r in rows:
        mid = re.search(r"pbancNo=([^&]+)", r["href"] or "")
        if not mid or mid.group(1) in seen:
            continue
        pid = mid.group(1)
        seen.add(pid)
        start, end = _dates(r["date"])
        r["field"] = re.sub(r"\s*\n\s*", ", ", r["field"].replace("모집분야 :", "").strip())
        r["progress"] = r["progress"].strip()
        items.append({
            "id": pid,
            "title": r["title"].strip(),
            "org": "금융감독원",
            "url": ROOT + r["href"],
            "posted": start,
            "due": end,
            "raw": r,
        })
    if not items:
        raise RuntimeError(f"fss: 표시 총계 {expected}인데 목록을 읽지 못함")
    if len(items) < expected:
        raise RuntimeError(f"fss: 수집 {len(items)} < 표시 총계 {expected}")
    return {"items": items, "expected": expected}
