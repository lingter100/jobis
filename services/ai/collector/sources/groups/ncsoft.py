"""엔씨소프트 채용 (careers.ncsoft.com) — NC·NC AI·NC QA 등 계열사 공고.

robots.txt 없음(제한 없음). 채용공고 화면(/apply/list)이 스스로 POST /interface/apply/list 로 20건씩 받아 그리고,
아래로 내리면 다음 쪽을 받는다. 응답의 record_count(화면 '총 N건의 공고')를 표시 총계로 쓴다.
상세는 /apply/view/<공고번호>?companyId=<법인>.
"""
from . import base

SITE = {
    "key": "ncsoft",
    "name": "엔씨소프트",
    "home": "https://careers.ncsoft.com/apply/list",
    "notes": "/apply/list 화면이 받는 /interface/apply/list(20건씩, 스크롤로 다음 쪽), 총계는 응답 record_count",
}

LIST = "https://careers.ncsoft.com/apply/list"
DETAIL = "https://careers.ncsoft.com/apply/view/{}?companyId={}"


def _d(s):
    return s.replace(".", "-")[:10] if s else None


def collect(page):
    with base.capture(page, r"/interface/apply/list") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got, 15)
        rows, total = {}, None
        for _ in range(30):
            for g in got:
                data = ((g["json"] or {}).get("result") or {}).get("data") or {}
                total = data.get("record_count", total)
                for x in data.get("record") or []:
                    rows.setdefault(x["jopenId"], x)
            if total is None or len(rows) >= total:
                break
            before = len(got)
            base.throttle(LIST)
            page.mouse.wheel(0, 20000)
            if not base.wait_for(page, lambda: len(got) > before, 6):
                break
    if not got:
        raise RuntimeError("ncsoft: /interface/apply/list 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("ncsoft: 응답에 record_count가 없음 — 응답 구조 변경 의심")
    items = [{
        "id": str(jopen_id),
        "title": (x.get("jopenNm") or "").strip(),
        "org": x.get("companyNm"),
        "url": DETAIL.format(jopen_id, x.get("regOpId") or ""),
        "posted": _d(x.get("startDt")),
        "due": _d(x.get("endDt")),
        "raw": x,
    } for jopen_id, x in rows.items()]
    if len(items) < total:
        raise RuntimeError(f"ncsoft: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
