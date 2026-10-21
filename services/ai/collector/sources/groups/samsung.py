"""삼성 그룹 채용 (SAMSUNG CAREERS).

/hr/ 페이지가 스스로 POST /hr/list.data (HTML 조각)를 받아 목록(#list)을 그린다. 조각 안의
<input class="divCnt" data-value=총건수 data-max=총쪽수> 가 표시 총계다. 페이지가 받은 조각만 읽고,
여러 쪽이면 사이트의 페이지 버튼(.pagination button[data-page])을 눌러 다음 조각을 받게 한다.
상세는 모달(detail.data)이라 고유 주소는 사이트 '공유' 버튼이 만드는 /hr/?no=<seqno> 를 쓴다.
"""
import html as htmllib
import re

from . import base

SITE = {
    "key": "samsung",
    "name": "삼성",
    "home": "https://www.samsungcareers.com",
    "notes": "/hr/ 페이지가 받아오는 list.data(HTML 조각) 응답을 읽고 페이지 버튼으로 다음 쪽 로드",
}

LIST_URL = "https://www.samsungcareers.com/hr/"
DETAIL = "https://www.samsungcareers.com/hr/?no={}"


def _txt(s):
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def _d(s):
    m = re.match(r"(\d{4})\.(\d{1,2})\.(\d{1,2})", s or "")
    return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}" if m else None


def _parse(frag):
    m = re.search(r'class="divCnt"[^>]*data-value="([\d,]*)"[^>]*data-max="(\d*)"', frag)
    total = int(m.group(1).replace(",", "")) if m and m.group(1) else None
    maxpage = int(m.group(2)) if m and m.group(2) else None
    out = []
    for li in re.findall(r"<li>(.*?)</li>", frag, re.S):
        a = re.search(r'<a [^>]*data-value="([\d,]+)"', li)
        if not a:
            continue
        seq = a.group(1).replace(",", "")
        company = re.search(r'<p class="company">(.*?)</p>', li, re.S)
        title = re.search(r'<h3 class="title">(.*?)</h3>', li, re.S)
        info = re.search(r'<p class="info">(.*?)</p>', li, re.S)
        period = re.search(r'<span class="period">(.*?)</span>', li, re.S)
        ptxt = _txt(period.group(1)) if period else ""
        dates = re.findall(r"\d{4}\.\d{1,2}\.\d{1,2}", ptxt)
        dday = re.search(r'<span class="flag blue">(.*?)</span>', li, re.S)
        tags = [_txt(t) for t in re.findall(r'<span class="flag grey">(.*?)</span>', li, re.S)]
        out.append({
            "seqno": seq,
            "company": _txt(company.group(1)) if company else None,
            "title": _txt(title.group(1)) if title else "",
            "type": _txt(re.sub(r'<span class="period">.*?</span>', "", info.group(1), flags=re.S)) if info else None,
            "period": ptxt,
            "start": _d(dates[0]) if dates else None,
            "end": _d(dates[1]) if len(dates) > 1 else None,
            "dday": _txt(dday.group(1)) if dday else None,
            "tags": tags,
        })
    return total, maxpage, out


def collect(page):
    frags = []  # (currentPageNo, html)

    def onresp(r):
        if "/hr/list.data" in r.url and r.request.method == "POST":
            try:
                m = re.search(r"currentPageNo=(\d+)", r.request.post_data or "")
                frags.append((int(m.group(1)) if m else None, r.text()))
            except Exception:
                pass

    page.on("response", onresp)
    try:
        base.goto(page, LIST_URL)
        base.wait_for(page, lambda: bool(frags), 20)
        if not frags:
            raise RuntimeError("삼성: list.data 응답을 받지 못함")
        total, maxpage, _ = _parse(frags[-1][1])
        for n in range(2, (maxpage or 1) + 1):
            btn = page.locator(f'.pagination button[data-page="{n}"]', has_text=str(n)).first
            if btn.count() == 0:
                btn = page.locator(".pagination button").last  # '>' 다음 묶음
            before = len(frags)
            base.throttle(LIST_URL)
            btn.click()
            if not base.wait_for(page, lambda: len(frags) > before and frags[-1][0] == n, 20):
                raise RuntimeError(f"삼성: {n}쪽 응답을 받지 못함")
    finally:
        page.remove_listener("response", onresp)

    items, seen = [], set()
    for _, frag in frags:
        t, _, rows = _parse(frag)
        if t is not None:
            total = t
        for x in rows:
            if x["seqno"] in seen:
                continue
            seen.add(x["seqno"])
            items.append({
                "id": x["seqno"],
                "title": x["title"],
                "org": x["company"],
                "url": DETAIL.format(x["seqno"]),
                "posted": x["start"],
                "due": x["end"],
                "raw": x,
            })
    if not items:
        raise RuntimeError("삼성: 목록이 비어 있음 (구조 변경 가능)")
    if total is not None and len(items) < total:
        raise RuntimeError(f"삼성: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
