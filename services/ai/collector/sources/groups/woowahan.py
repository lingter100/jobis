"""우아한형제들(배달의민족) 채용 (career.woowahan.com).

robots.txt 허용. 채용공고 화면(/recruitment)이 스스로 /w1/recruits?...&page=N&size=21 을 받아 그리고,
아래로 내리면 다음 쪽을 받는다. 응답의 totalSize를 표시 총계로 쓴다. 상세는 /recruitment/<공고번호>/detail.
마감일 9999-12-31은 채용 시 마감(상시)이다.
"""
from . import base

SITE = {
    "key": "woowahan",
    "name": "우아한형제들",
    "home": "https://career.woowahan.com/recruitment",
    "notes": "/recruitment 화면이 받는 /w1/recruits(21건씩, 스크롤로 다음 쪽), 총계는 응답 totalSize",
}

LIST = "https://career.woowahan.com/recruitment"
DETAIL = "https://career.woowahan.com/recruitment/{}/detail"


def collect(page):
    with base.capture(page, r"/w1/recruits\?") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got, 15)
        rows, total = {}, None
        for _ in range(30):
            for g in got:
                data = (g["json"] or {}).get("data") or {}
                total = data.get("totalSize", total)
                for x in data.get("list") or []:
                    rows.setdefault(x["recruitNumber"], x)
            if total is None or len(rows) >= total:
                break
            before = len(got)
            base.throttle(LIST)
            page.mouse.wheel(0, 20000)
            if not base.wait_for(page, lambda: len(got) > before, 6):
                break
    if not got:
        raise RuntimeError("woowahan: /w1/recruits 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("woowahan: 응답에 totalSize가 없음 — 응답 구조 변경 의심")
    items = []
    for number, x in rows.items():
        end = x.get("recruitEndDate") or ""
        items.append({
            "id": number,
            "title": (x.get("recruitName") or "").strip(),
            "org": "우아한형제들",
            "url": DETAIL.format(number),
            "posted": (x.get("recruitOpenDate") or "")[:10] or None,
            "due": None if end.startswith("9999") else end[:10] or None,
            "raw": x,
        })
    if len(items) < total:
        raise RuntimeError(f"woowahan: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
