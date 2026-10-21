"""KT 그룹 채용 (recruit.kt.com) — KT 및 그룹사(BC카드, kt cloud, kt ds ...) 공고.

robots.txt: 'Allow: /'. 채용공고 화면(/careers)을 열면 페이지가 스스로
/api/recruit?currentPage=1&pageSize=100&isInProgress=true 를 호출해 진행 중 공고를 한 번에 받아 그린다.
그 응답을 capture()로 읽고, 화면의 '총 N건의 채용이 진행 중 입니다.' 를 표시 총계로 쓴다.
(공고가 100건을 넘으면 페이지가 넘김 버튼을 그릴 것으로 보여 '다음' 버튼을 눌러 이어 받는다.)
"""
import re

from . import base

SITE = {
    "key": "kt",
    "name": "KT",
    "home": "https://recruit.kt.com/careers",
    "notes": "/careers 화면이 받는 /api/recruit(isInProgress=true) 응답을 읽음, 총계는 화면 '총 N건'",
}

LIST = "https://recruit.kt.com/careers"
DETAIL = "https://recruit.kt.com/careers/{}"


def _d(s):
    return s[:10] if s and re.match(r"\d{4}-\d{2}-\d{2}", s) else None


def _total(page):
    m = re.search(r"총\s*([\d,]+)\s*건", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    with base.capture(page, r"/api/recruit\?") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got and _total(page) is not None, 20)
        total = _total(page)
        rows = {}

        def absorb():
            for g in got:
                j = g["json"]
                if isinstance(j, dict) and j.get("isSuccess") and isinstance(j.get("data"), list):
                    for x in j["data"]:
                        if x.get("isInProgress", True):
                            rows.setdefault(x["recruitNoticeSn"], x)

        absorb()
        # 100건 초과 시: 사이트 자체의 페이지 넘김 버튼을 눌러 다음 묶음을 받게 한다.
        for _ in range(50):
            if total is None or len(rows) >= total:
                break
            nxt = page.query_selector("[class*=pagination] [class*=next]:not([disabled]), [aria-label*='다음']")
            if not nxt:
                break
            before = len(got)
            base.throttle(LIST)
            nxt.click()
            base.wait_for(page, lambda: len(got) > before, 10)
            absorb()

    if not rows:
        raise RuntimeError("kt: /api/recruit 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("kt: 화면의 '총 N건' 표시를 찾지 못함 — 페이지 구조 변경 의심")

    items = []
    for sn, x in rows.items():
        name = (x.get("recruitNoticeName") or "").strip()
        m = re.match(r"\[([^\]]+)\]", name)
        items.append({
            "id": str(sn),
            "title": name,
            "org": m.group(1).strip() if m else None,  # 접두어 없으면 미상 → 실행기가 SITE 이름으로 채움
            "url": DETAIL.format(sn),
            "posted": _d(x.get("receiveStartDatetime")),
            "due": _d(x.get("receiveEndDatetime")),
            "raw": x,
        })
    if len(items) < total:
        raise RuntimeError(f"kt: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
