"""네이버 채용 (recruit.navercorp.com).

목록 페이지(/rcrt/list.do)는 첫 10건을 서버에서 그려 보내고, 나머지는 화면 하단 감시 요소(.observe-item)가
보이면 페이지 스스로 /rcrt/loadJobList.do 를 호출해 10건씩 덧붙인다(무한 스크롤).
→ 목록 페이지를 열고 하단으로 스크롤하며 페이지가 받아오는 응답을 capture()로 읽는다. API 직접 호출 없음.
표시 총계는 스크립트 변수 totalRows (화면의 'n / 총계' 표시와 같은 값).
"""
import re

from . import base

SITE = {
    "key": "naver",
    "name": "네이버",
    "home": "https://recruit.navercorp.com/rcrt/list.do",
    "notes": "목록 페이지 열고 무한 스크롤 → 페이지가 받는 /rcrt/loadJobList.do 응답 + 첫 화면 카드 DOM",
}

LIST = "https://recruit.navercorp.com/rcrt/list.do"
DETAIL = "https://recruit.navercorp.com/rcrt/view.do?annoId={}&lang=ko"
OPEN_ENDED = ("2999.12.31", "2099.12.31")  # 상시모집 / 채용시 마감


def _date(s):
    if not s:
        return None
    m = re.search(r"(\d{4})[.\-/](\d{2})[.\-/](\d{2})", s)
    if not m or f"{m.group(1)}.{m.group(2)}.{m.group(3)}" in OPEN_ENDED:
        return None
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"


def _cards(page):
    return page.eval_on_selector_all(
        ".card_list li.card_item",
        r"""els => els.map(e => {
            const a = e.querySelector('a.card_link');
            const m = a && (a.getAttribute('onclick') || '').match(/show\('?(\d+)/);
            const dd = [...e.querySelectorAll('dd.info_text')].map(x => x.innerText.trim());
            const logo = e.querySelector('.company_logo .blind');
            return {annoId: m ? m[1] : null, title: (e.querySelector('.card_title') || {}).innerText,
                    info: dd, company: logo ? logo.innerText.trim() : null,
                    disabled: e.classList.contains('disabled')};
        })""",
    )


def collect(page):
    with base.capture(page, r"/rcrt/loadJobList\.do") as got:
        base.goto(page, LIST)
        total = page.evaluate("typeof totalRows === 'number' ? totalRows : null")
        if total is None:
            raise RuntimeError("naver: totalRows(표시 총계)를 찾지 못함 — 페이지 구조 변경 의심")
        # 페이지 자체의 무한 스크롤을 유도: 하단 감시 요소를 화면에 보이게 한다.
        stale = 0
        while len(_cards(page)) < total and stale < 5:
            before = len(_cards(page))
            base.throttle(LIST)  # 스크롤 한 번 = 같은 호스트 요청 한 번 → 1초 간격
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(300)
            page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            base.wait_for(page, lambda: len(_cards(page)) > before, seconds=8)
            stale = stale + 1 if len(_cards(page)) == before else 0
        cards = _cards(page)

    raw_by_id = {}
    for g in got:
        for x in (g["json"] or {}).get("list", []):
            raw_by_id[str(x.get("annoId"))] = x

    items, seen = [], set()
    for c in cards:
        aid = c["annoId"]
        if not aid or aid in seen:
            continue
        seen.add(aid)
        info = c["info"] + [""] * 5
        period = info[4]
        r = raw_by_id.get(aid)
        if r:
            posted, due = _date(r.get("staYmdTime")), _date(r.get("endYmdTime"))
            org = r.get("sysCompanyCdNm") or c["company"]
        else:
            parts = period.split("~")
            posted = _date(parts[0]) if len(parts) == 2 else None
            due = _date(parts[1]) if len(parts) == 2 else None
            org = c["company"]
        items.append({
            "id": aid,
            "title": (c["title"] or "").strip(),
            "org": org or "NAVER",
            "url": DETAIL.format(aid),
            "posted": posted,
            "due": due,
            "raw": r or {"dept": info[0], "field": info[1], "career": info[2], "empType": info[3],
                         "period": period, "company": c["company"], "disabled": c["disabled"]},
        })

    if not items:
        raise RuntimeError("naver: 공고 카드를 하나도 읽지 못함")
    if len(items) < total:
        raise RuntimeError(f"naver: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
