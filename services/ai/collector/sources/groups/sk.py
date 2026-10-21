"""SK 그룹 채용 (SK Careers).

목록 페이지 /Recruit 가 스스로 POST /Recruit/GetRecruitList 를 호출해 진행 중 공고 전체(totalCount + list)를
한 번에 받아온다. 그 응답만 capture()로 읽는다. 표시 총계는 응답 totalCount 와 화면 "현재 총 N건".
"""
import re
from datetime import datetime

from . import base

SITE = {
    "key": "sk",
    "name": "SK",
    "home": "https://www.skcareers.com",
    "notes": "/Recruit 페이지가 받아오는 GetRecruitList(JSON, 전체 목록 한 번에) 응답 캡처",
}

LIST_URL = "https://www.skcareers.com/Recruit"
DETAIL = "https://www.skcareers.com/Recruit/Detail/{}"


def _date(s):
    if not s:
        return None
    s = re.sub(r"\(.*?\)", "", s).strip()  # "September 09, 2026(Wed)"
    try:
        return datetime.strptime(s, "%B %d, %Y").strftime("%Y-%m-%d")
    except ValueError:
        return None


def collect(page):
    with base.capture(page, r"/Recruit/GetRecruitList", "POST") as got:
        base.goto(page, LIST_URL)
        base.wait_for(page, lambda: bool(got), 20)
    if not got:
        raise RuntimeError("SK: GetRecruitList 응답을 받지 못함")
    j = got[-1]["json"]
    if not j.get("success") or "list" not in j:
        raise RuntimeError(f"SK: 목록 응답 이상 {str(j)[:200]}")
    expected = j.get("totalCount")
    m = re.search(r"현재 총\s*([\d,]+)\s*건", page.inner_text("body"))
    if m and expected is None:
        expected = int(m.group(1).replace(",", ""))
    items = []
    seen = set()
    for x in j["list"]:
        nid = x.get("noticeID") or str(x.get("jobNoticeNo"))
        if not nid or nid in seen:
            continue
        seen.add(nid)
        items.append({
            "id": nid,
            "title": (x.get("title") or "").strip(),
            "org": x.get("corpName"),
            "url": DETAIL.format(nid),
            "posted": _date(x.get("start")),
            "due": _date(x.get("end")),
            "raw": x,
        })
    if not items:
        raise RuntimeError("SK: 목록이 비어 있음")
    if expected is not None and len(items) < expected:
        raise RuntimeError(f"SK: 수집 {len(items)} < 표시 총계 {expected}")
    return {"items": items, "expected": expected}
