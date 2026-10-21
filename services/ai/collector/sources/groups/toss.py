"""토스 채용 (toss.im/career) — 토스·토스뱅크·토스증권·토스페이먼츠 등 계열사 공고.

robots.txt 허용. 채용공고 화면(/career/jobs)이 그린 공고 링크(job-detail?job_id=)를 읽는다. 링크 글은
"제목\n\n태그 ・ 태그\n회사 줄임말"(증권·페이먼츠·뱅크·토스 …) 모양이다. 화면의 'N개의 포지션이 열려있어요'를 표시 총계로 쓴다.
접수 기간을 따로 표시하지 않아 제목의 '(~10/25)'만 마감일로 읽고, 없으면 상시(수시)로 둔다.
"""
import re
from datetime import date

from . import base

SITE = {
    "key": "toss",
    "name": "토스",
    "home": "https://toss.im/career/jobs",
    "notes": "/career/jobs 화면의 job-detail 링크, 총계는 화면 'N개의 포지션', 마감일은 제목의 (~M/D)만",
}

LIST = "https://toss.im/career/jobs"
DUE_IN_TITLE = re.compile(r"\(\s*~\s*(\d{1,2})\s*/\s*(\d{1,2})\s*\)")


def _company(short):
    """'증권' → '토스증권'. 여러 계열사 공동 공고('토스 외 3개 계열사')는 '토스'."""
    short = re.sub(r"\s*외\s*\d+\s*개\s*계열사", "", (short or "").strip())
    return short if short.startswith("토스") else f"토스{short}"


def _due(title, today=None):
    """제목의 '(~10/25)' → 마감일. 오늘보다 이른 달이면 다음 해로 본다."""
    m = DUE_IN_TITLE.search(title)
    if not m:
        return None
    today = today or date.today()
    month, day = int(m.group(1)), int(m.group(2))
    year = today.year + (1 if month < today.month - 6 else 0)
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def _total(page):
    m = re.search(r"([\d,]+)\s*개의\s*포지션", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    base.goto(page, LIST)
    page.wait_for_selector("a[href*='job_id=']", timeout=30000)
    base.wait_for(page, lambda: _total(page) is not None, 10)
    total = _total(page)
    links = page.eval_on_selector_all("a[href*='job_id=']", "els => els.map(e => [e.href, e.innerText])")
    rows = {}
    for href, text in links:
        m = re.search(r"job_id=(\d+)", href)
        lines = [s.strip() for s in text.split("\n") if s.strip()]
        if not m or not lines:
            continue
        title = lines[0]
        rows.setdefault(m.group(1), {
            "id": m.group(1),
            "title": title,
            "org": _company(lines[-1] if len(lines) > 1 else ""),
            "url": href,
            "posted": None,
            "due": _due(title),
            "raw": {"text": text},
        })
    if not rows:
        raise RuntimeError("toss: 공고 링크를 찾지 못함 — 페이지 구조 변경 의심")
    if total is None:
        raise RuntimeError("toss: 화면의 'N개의 포지션' 표시를 찾지 못함 — 페이지 구조 변경 의심")
    items = list(rows.values())
    if len(items) < total:
        raise RuntimeError(f"toss: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
