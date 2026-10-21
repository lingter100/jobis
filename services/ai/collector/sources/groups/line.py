"""LINE 채용 (careers.linecorp.com) — LINE Plus·LINE Pay·IPX 등 한국 근무 공고.

robots.txt 허용. 한국어 채용공고 화면(/ko/jobs)이 스스로 page-data/ko/jobs/page-data.json 을 받는데,
그 안의 allStrapiJobs에 전 세계 공고가 모두 들어 있다. 화면의 'N 개의 채용공고'는 전 세계 게시 중(publish) 공고 수라
받은 게시 중 공고가 그보다 적으면 실패로 보고, 그중 한국 도시 근무이고 마감 전(또는 채용 시 마감)인 공고만 넘긴다.
(타이베이 등 해외 근무가 2/3라 표시 총계는 한국 공고 수가 아니다.) 상세는 /ko/jobs/<strapiId>.
"""
import re
from datetime import datetime, timedelta, timezone

from . import base

SITE = {
    "key": "line",
    "name": "LINE",
    "home": "https://careers.linecorp.com/ko/jobs",
    "notes": "/ko/jobs 화면이 받는 page-data.json의 allStrapiJobs 중 한국 도시·공개·마감 전, 총계는 화면 'N 개의 채용공고'",
}

LIST = "https://careers.linecorp.com/ko/jobs"
DETAIL = "https://careers.linecorp.com/ko/jobs/{}"
KOREA_CITIES = {"Bundang", "Seoul", "Gwacheon"}
KST = timezone(timedelta(hours=9))


def _kst_date(iso):
    """'2026-10-31T14:59:00.000Z' → 한국 날짜 '2026-10-31'."""
    if not iso:
        return None
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(KST).date().isoformat()


def _total(page):
    m = re.search(r"([\d,]+)\s*개의\s*채용공고", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    with base.capture(page, r"page-data/ko/jobs/page-data\.json") as got:
        base.goto(page, LIST)
        base.wait_for(page, lambda: got and _total(page) is not None, 20)
        total = _total(page)
    if not got:
        raise RuntimeError("line: page-data.json 목록 응답을 받지 못함")
    if total is None:
        raise RuntimeError("line: 화면의 'N 개의 채용공고' 표시를 찾지 못함 — 페이지 구조 변경 의심")
    jobs = [e["node"] for e in got[0]["json"]["result"]["data"]["allStrapiJobs"]["edges"]]
    published = [x for x in jobs if x.get("publish")]
    if len(published) < total:
        raise RuntimeError(f"line: 게시 중 {len(published)} < 표시 총계 {total}")
    today = datetime.now(KST).date().isoformat()
    items = []
    for x in published:
        cities = {c["name"] for c in x.get("cities") or []}
        due = None if x.get("until_filled") else _kst_date(x.get("end_date"))
        if not cities & KOREA_CITIES or (due and due < today):
            continue
        companies = [c["name"] for c in x.get("companies") or []]
        items.append({
            "id": str(x["strapiId"]),
            "title": (x.get("title") or "").strip(),
            "org": companies[0] if companies else "LINE",
            "url": DETAIL.format(x["strapiId"]),
            "posted": _kst_date(x.get("start_date")),
            "due": due,
            "raw": x,
        })
    # 표시 총계는 전 세계 수라 한국 공고 수와 비교하지 않는다 (위에서 전체 수신은 확인함)
    return {"items": items, "expected": None}
