"""넷마블 채용 (career.netmarble.com) — 넷마블·넷마블네오·넷마블넥서스 등 계열사 공고.

robots.txt 허용. 채용공고 화면(/announce)이 스스로 /api/v1/apply/announces?page=1&size=1000 으로 진행 중 공고를
한 번에 받는다. 화면의 '총 N개의 채용이 진행 중'을 표시 총계로 쓴다. 상세는 /announce/view?anno_id=<번호>.
마감일 2999-12-31은 채용 시 마감(상시)이다.
"""
import re

from . import base

SITE = {
    "key": "netmarble",
    "name": "넷마블",
    "home": "https://career.netmarble.com/announce",
    "notes": "/announce 화면이 받는 /api/v1/apply/announces(size=1000), 총계는 화면 '총 N개의 채용'",
}

LIST = "https://career.netmarble.com/announce"
DETAIL = "https://career.netmarble.com/announce/view?anno_id={}"


def _total(page):
    m = re.search(r"총\s*([\d,]+)\s*개의\s*채용", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    with base.capture(page, r"/api/v1/apply/announces") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got and _total(page) is not None, 20)
        total = _total(page)
    if not got:
        raise RuntimeError("netmarble: /api/v1/apply/announces 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("netmarble: 화면의 '총 N개의 채용' 표시를 찾지 못함 — 페이지 구조 변경 의심")
    items = []
    for x in got[0]["json"].get("content") or []:
        end = x.get("endDate") or ""
        items.append({
            "id": str(x["carAnnoId"]),
            "title": (x.get("annoSubject") or "").strip(),
            "org": x.get("companyNm"),
            "url": DETAIL.format(x["carAnnoId"]),
            "posted": (x.get("staDate") or "")[:10] or None,
            "due": None if end.startswith("2999") else end[:10] or None,
            "raw": x,
        })
    if len(items) < total:
        raise RuntimeError(f"netmarble: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
