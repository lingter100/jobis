"""롯데 그룹 채용 (recruit.lotte.co.kr).

주소: 예전 recruit.lotte.com 은 DNS 없음. 현재 공식 채용 사이트는 recruit.lotte.co.kr.
robots.txt: /robots.txt 가 파일이 아니라 HTML 오류 페이지(200)로 응답 → 규칙 없음(제한 없음)으로 해석.
채용공고 목록(/apply/announcement)은 서버가 진행 중 공고 전체를 한 화면 HTML에 그려서 준다(페이지 넘김 없음).
화면을 열어 job-card-list 의 카드만 읽는다. 표시 총계: 목록 머리의 "전체(N)".
사이트에 봇 판별 스크립트가 있으나(일반 브라우저처럼 통과되면) 그대로 열 뿐 우회는 하지 않는다.
판별에 걸려 목록이 안 나오면 예외로 멈춘다.
"""
import re

from . import base

SITE = {"key": "lotte", "name": "롯데", "home": "https://recruit.lotte.co.kr/apply/announcement",
        "notes": "채용공고 목록 화면(서버 렌더링, 한 화면에 전체)의 카드와 '전체(N)' 총계를 읽음"}

LIST = SITE["home"]
ORIGIN = "https://recruit.lotte.co.kr"

JS = """() => {
  const tot = document.querySelector('.right-area h4 [data-class=text1], .right-area h4');
  const cards = [...document.querySelectorAll('ul.job-card-list > li .job-card-group')].map(c => {
    const a = c.querySelector('.card-tit a');
    return {type: (c.querySelector('.ico-bage-anncmtype')||{}).textContent,
            company: (c.querySelector('.cmp-name')||{}).textContent,
            title: a ? a.textContent : null, href: a ? a.getAttribute('href') : null,
            date: (c.querySelector('.card-foot .date')||{}).textContent,
            dday: (c.querySelector('.card-foot .dday')||{}).textContent};
  });
  return {total: tot ? tot.textContent : null, cards};
}"""


def _d(s):
    m = re.search(r"(\d{4})\.(\d{2})\.(\d{2})", s or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def collect(page):
    base.goto(page, LIST)
    base.wait_for(page, lambda: page.locator("ul.job-card-list > li").count() > 0, seconds=20)
    got = page.evaluate(JS)
    m = re.search(r"전체\s*\((\d+)\)", got.get("total") or "")
    expected = int(m.group(1)) if m else None
    if expected is None:
        raise RuntimeError(f"롯데: 표시 총계 '전체(N)'를 찾지 못함 (화면 제목: {page.title()})")
    items = []
    for c in got["cards"]:
        mm = re.search(r"/detail/(\d+)", c.get("href") or "")
        if not mm:
            continue
        dates = (c.get("date") or "").split("~")
        dday = (c.get("dday") or "").strip()
        items.append({
            "id": mm.group(1),
            "title": (c.get("title") or "").strip(),
            "org": (c.get("company") or "").strip() or None,
            "url": f"{ORIGIN}/apply/announcement/detail/{mm.group(1)}",
            "posted": _d(dates[0]) if dates else None,
            "due": _d(dates[1]) if len(dates) > 1 else None,
            "raw": {k: (v.strip() if isinstance(v, str) else v) for k, v in c.items()},
        })
    if not items:
        if expected == 0:
            return {"items": [], "expected": 0}  # 화면이 명시적으로 '전체(0)'이라 말할 때만
        raise RuntimeError("롯데: 목록 카드 0건 (화면 구조 변경 또는 차단 의심)")
    if len(items) < expected:
        raise RuntimeError(f"롯데: 수집 {len(items)}건 < 표시 총계 {expected}건")
    return {"items": items, "expected": expected}
