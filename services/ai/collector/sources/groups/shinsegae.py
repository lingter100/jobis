"""신세계그룹 채용 (job.shinsegae.com) — 이마트·신세계아이앤씨·SSG.COM 등 계열사 공고.

robots.txt 없음(404, 제한 없음). 채용공고 화면(/rcrut)이 스스로 /api/rcrut?sort=1&rcrutSeCd=10&rcrutSeCd=11
(신입·경력)을 받아 진행 중 공고를 한 번에 그린다. 화면의 '현재 진행 중인 채용은 N건 입니다.'를 표시 총계로 쓴다.
상세 주소는 /rcrut/detail/<공고번호>.
"""
import re

from . import base

SITE = {
    "key": "shinsegae",
    "name": "신세계",
    "home": "https://job.shinsegae.com/rcrut",
    "notes": "/rcrut 화면이 받는 /api/rcrut 응답, 총계는 화면 '진행 중인 채용은 N건'",
}

LIST = "https://job.shinsegae.com/rcrut"
DETAIL = "https://job.shinsegae.com/rcrut/detail/{}"


def _total(page):
    m = re.search(r"진행\s*중인\s*채용은\s*([\d,]+)\s*건", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    with base.capture(page, r"/api/rcrut\?") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got and _total(page) is not None, 20)
        total = _total(page)
    rows = next((g["json"].get("body") for g in got if isinstance(g["json"], dict)), None)
    if not isinstance(rows, list):
        raise RuntimeError("shinsegae: /api/rcrut 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("shinsegae: 화면의 '진행 중인 채용은 N건' 표시를 찾지 못함 — 페이지 구조 변경 의심")

    items = []
    for x in rows:
        if x.get("delYn") == "Y":
            continue
        end = x.get("rcptEndDt") or ""
        items.append({
            "id": str(x["pbancBscNo"]),
            "title": (x.get("pbancNm") or "").strip(),
            "org": x.get("coNm"),
            "url": DETAIL.format(x["pbancBscNo"]),
            "posted": (x.get("rcptBgngDt") or "")[:10] or None,
            "due": end[:10] or None,
            "raw": x,
        })
    if len(items) < total:
        raise RuntimeError(f"shinsegae: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
