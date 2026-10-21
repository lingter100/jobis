"""HD현대 그룹 채용 (recruit.hd.com) — HD현대중공업·HD현대일렉트릭·HD하이드로젠 등 계열사 공고.

robots.txt 허용. 첫 화면(/kr)이 스스로 /api/v1/jobda/getRecruitNoticeList?isPost=true 를 받아
지난 공고까지 전체 목록(약 600건)을 그린다. 그중 접수 마감 전인 것만 진행 중 공고로 본다.
화면의 '현재 진행중인 공고 전체 N건'을 표시 총계로 쓴다.
공고별 고유 주소가 없는 단일 페이지 앱이라 링크는 채용 첫 화면으로 두고, 본문은 목록 응답의 contents를 쓴다
(details.from_raw).
"""
import re
from datetime import datetime

from . import base

SITE = {
    "key": "hd",
    "name": "HD현대",
    "home": "https://recruit.hd.com/kr",
    "notes": "/kr 화면이 받는 getRecruitNoticeList(isPost=true) 중 접수 마감 전, 총계는 화면 '전체 N건'",
}

LIST = "https://recruit.hd.com/kr"


def _total(page):
    m = re.search(r"현재\s*진행중인\s*공고\s*전체\s*([\d,]+)\s*건", re.sub(r"\s+", " ", page.inner_text("body")))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    with base.capture(page, r"/api/v1/jobda/getRecruitNoticeList") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got and _total(page) is not None, 20)
        total = _total(page)
    data = next((g["json"].get("data") for g in got if isinstance(g["json"], dict)), None)
    if not isinstance(data, list):
        raise RuntimeError("hd: getRecruitNoticeList 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("hd: 화면의 '전체 N건' 표시를 찾지 못함 — 페이지 구조 변경 의심")

    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    items = []
    for x in data:
        if not x.get("isPost") or (x.get("receiveEndDatetime") or "") < now:
            continue
        end = x.get("receiveEndDatetime") or ""
        items.append({
            "id": str(x["recruitNoticeSn"]),
            "title": (x.get("recruitNoticeName") or "").strip(),
            "org": x.get("companyCategory"),
            "url": LIST,
            "posted": (x.get("receiveStartDatetime") or "")[:10] or None,
            # 상시 인재풀은 2099-12-31로 온다 → 마감일 없음(수시)
            "due": None if end.startswith("2099") else end[:10] or None,
            "raw": x,
        })
    if len(items) < total:
        raise RuntimeError(f"hd: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
