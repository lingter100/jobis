"""당근 채용 (careers.daangn.com) — 당근·당근페이 등 공고.

robots.txt 허용. 채용공고 화면(/jobs/)이 서버에서 그린 HTML에 공고 카드(li[data-job-card])가 모두 들어 있다.
카드 안의 제목·회사·고용 형태를 읽고, 화면의 직군별 숫자 합계를 표시 총계로 쓴다. 상세는 /jobs/role/<번호>/.
접수 기간을 표시하지 않는 상시 채용이라 시작일·마감일은 비워 둔다(수시, '시작일 미표기').
"""
import html as htmllib
import re

from . import base

SITE = {
    "key": "daangn",
    "name": "당근",
    "home": "https://careers.daangn.com/jobs/",
    "notes": "/jobs/ 서버 HTML의 li[data-job-card] 카드, 총계는 직군별 숫자 합계",
}

LIST = "https://careers.daangn.com/jobs/"
DETAIL = "https://careers.daangn.com/jobs/role/{}/"
CARD = re.compile(r'<li[^>]*data-job-card[^>]*>(.*?)</li>\s*(?=<li[^>]*data-job-card|</ul>)', re.DOTALL)
# 직군 필터의 큰 분류 (하위 직무 숫자와 겹치지 않게 큰 분류만 더한다)
DIVISIONS = ("Tech", "Product Management", "Operations", "Design", "Business", "Corporate")


def _txt(s):
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def _total(page_html):
    text = re.sub(r"\|+", "|", re.sub(r"<[^>]+>", "|", page_html))
    counts = {}
    for name in DIVISIONS:
        m = re.search(rf"\|\s*{re.escape(name)}\s*\|\s*(\d+)\s*\|", text)
        if m:
            counts[name] = int(m.group(1))
    return sum(counts.values()) if counts else None


def collect(page):
    base.goto(page, LIST)
    page_html = page.content()
    total = _total(page_html)
    rows = {}
    for card in CARD.findall(page_html):
        m = re.search(r'href="/jobs/role/(\d+)/"', card)
        title = re.search(r'<span class="align-middle[^"]*">(.*?)</span>', card, re.DOTALL)
        tags = [_txt(t) for t in re.findall(r"<li[^>]*>(.*?)</li>", card, re.DOTALL)]
        if not m or not title:
            continue
        rows.setdefault(m.group(1), {
            "id": m.group(1),
            "title": _txt(title.group(1)),
            "org": tags[0] if tags else "당근",
            "url": DETAIL.format(m.group(1)),
            "posted": None,
            "due": None,
            "raw": {"tags": tags},
        })
    if not rows:
        raise RuntimeError("daangn: 공고 카드를 찾지 못함 — 페이지 구조 변경 의심")
    if total is None:
        raise RuntimeError("daangn: 직군별 숫자를 찾지 못함 — 페이지 구조 변경 의심")
    items = list(rows.values())
    if len(items) < total:
        raise RuntimeError(f"daangn: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
