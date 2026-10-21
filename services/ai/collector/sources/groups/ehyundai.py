"""현대백화점그룹 채용 (recruit.ehyundai.com) — 현대백화점·현대그린푸드·현대이지웰·한섬 등 계열사 공고.

robots.txt 허용. 채용공고 화면(list.nhd?applYn=Y, 지원 가능 공고만)이 스스로
POST selectHireAnnouncementList.nhd 로 10건씩 HTML 조각을 받아 그린다. 화면의 페이지 번호 버튼을 눌러
다음 조각을 받게 하고, '총 N개'를 표시 총계로 쓴다. 상세는 view.nhd?hireId=..&regCoCd=..
"""
import html as htmllib
import re

from . import base

SITE = {
    "key": "ehyundai",
    "name": "현대백화점",
    "home": "https://recruit.ehyundai.com/recruit-info/announcement/list.nhd?applYn=Y",
    "notes": "list.nhd?applYn=Y 화면이 받는 selectHireAnnouncementList 조각(10건씩), 페이지 버튼으로 다음, 총계는 '총 N개'",
}

LIST = "https://recruit.ehyundai.com/recruit-info/announcement/list.nhd?applYn=Y"
DETAIL = "https://recruit.ehyundai.com/recruit-info/announcement/view.nhd?hireId={}&regCoCd={}"
ITEM = re.compile(r'class="left listView" data-hire-id="(\d+)" data-reg-co-cd="([^"]+)">(.*?)</a>', re.DOTALL)


def _txt(s):
    return re.sub(r"\s+", " ", htmllib.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def _d(s):
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{2})", s or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def _parse(frag):
    out = []
    for hire_id, co_cd, body in ITEM.findall(frag):
        company = re.search(r'<p class="f16b\s*">(.*?)</p>', body, re.DOTALL)
        title = re.search(r'<p class="f32b">(.*?)</p>', body, re.DOTALL)
        kind = re.search(r'<p class="cate[^"]*">(.*?)</p>', body, re.DOTALL)
        period = re.search(r'<p class="date">(.*?)</p>', body, re.DOTALL)
        start, _, end = _txt(period.group(1) if period else "").partition("~")
        out.append({
            "id": f"{co_cd}-{hire_id}",
            "title": _txt(title.group(1) if title else ""),
            "org": _txt(company.group(1) if company else "") or None,
            "url": DETAIL.format(hire_id, co_cd),
            "posted": _d(start),
            "due": _d(end),
            "raw": {"hireId": hire_id, "regCoCd": co_cd, "hireGb": _txt(kind.group(1)) if kind else None,
                    "period": _txt(period.group(1)) if period else None},
        })
    return out


def _total(page):
    m = re.search(r"총\s*([\d,]+)\s*개", page.inner_text("body"))
    return int(m.group(1).replace(",", "")) if m else None


def collect(page):
    frags = []

    def on(r):
        if "selectHireAnnouncementList" in r.url:
            try:
                frags.append(r.text())
            except Exception:  # 페이지를 떠나며 끊긴 응답은 건너뛴다
                pass
    page.on("response", on)
    try:
        base.goto(page, LIST)
        base.wait_for(page, lambda: frags and _total(page) is not None, 20)
        total = _total(page)
        if not frags:
            raise RuntimeError("ehyundai: selectHireAnnouncementList 목록 응답을 받지 못함")
        if total is None:
            raise RuntimeError("ehyundai: 화면의 '총 N개' 표시를 찾지 못함 — 페이지 구조 변경 의심")
        rows = {it["id"]: it for it in _parse(frags[-1])}
        # 사이트의 페이지 번호 버튼을 눌러 다음 조각을 받게 한다 (5쪽마다 '다음 묶음' 버튼)
        for page_no in range(2, total // 10 + 2):
            if len(rows) >= total:
                break
            button = page.query_selector(f"a.pageSet:text-is('{page_no}')") or page.query_selector("a.next.pageSet")
            if not button:
                break
            before = len(frags)
            base.throttle(LIST)
            button.click()
            base.wait_for(page, lambda: len(frags) > before, 10)
            for it in _parse(frags[-1]):
                rows.setdefault(it["id"], it)
    finally:
        page.remove_listener("response", on)
    items = list(rows.values())
    if len(items) < total:
        raise RuntimeError(f"ehyundai: 수집 {len(items)} < 표시 총계 {total}")
    return {"items": items, "expected": total}
