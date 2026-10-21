"""한화 그룹 채용 (한화인, www.hanwhain.com).

robots.txt: www.hanwhain.com, 목록 API 호스트 hwadm.hanwhain.com 모두 /robots.txt 가 SPA의 HTML(200)을 돌려줌
→ 규칙 없음(제한 없음). 대기열 호스트 waiting.hanwhain.com 은 "Disallow:"(빈 값, 전체 허용).
그래도 API를 직접 부르지 않고, 채용공고 화면(/portal/apply/recruit)을 열어 화면이 스스로 받아오는
POST hwadm.hanwhain.com/new-backend/portal/api/rcRecruit/search-rcrt 응답(20건씩)만 capture()로 읽는다.
다음 페이지는 화면 맨 아래로 스크롤하면(무한 스크롤) 화면이 page=1,2.. 로 더 받아온다. hasNext=false 까지.
표시 총계: 첫 응답 totalCount (= 화면 "전체: N건").
"""
import re

from . import base

SITE = {"key": "hanwha", "name": "한화", "home": "https://www.hanwhain.com/portal/apply/recruit",
        "notes": "채용공고 화면이 받는 rcRecruit/search-rcrt 응답을 capture, 무한 스크롤로 hasNext=false 까지"}

LIST = SITE["home"]
DETAIL = "https://www.hanwhain.com/portal/apply/recruit/detail?rtSeq={}"
API = "https://hwadm.hanwhain.com/new-backend/portal/api/rcRecruit/search-rcrt"


def _d(s):
    m = re.match(r"(\d{4})\.(\d{2})\.(\d{2})", s or "")
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def collect(page):
    if not base.robots_ok(API):  # 화면이 부르는 API 호스트 규칙도 확인(바뀌면 멈춤)
        raise RuntimeError("한화: 목록 API 호스트 robots.txt 가 막음 → 수집 중단")
    by_id, expected, last = {}, None, None
    with base.capture(page, r"rcRecruit/search-rcrt$", method="POST") as got:
        base.goto(page, LIST)
        if not base.wait_for(page, lambda: len(got) > 0, seconds=20):
            raise RuntimeError("한화: 목록 응답(search-rcrt)을 받지 못함 (대기열/차단 의심)")
        done = 0
        stalls = 0
        while True:
            for g in got[done:]:
                d = (g["json"] or {}).get("data") or {}
                if expected is None:
                    expected = d.get("totalCount", d.get("filteredCount"))
                for r in d.get("list") or []:
                    by_id[str(r["rtSeq"])] = r
                last = d
            done = len(got)
            if last is not None and not last.get("hasNext"):
                break
            base.throttle(API)
            page.mouse.wheel(0, 20000)
            page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            if not base.wait_for(page, lambda: len(got) > done, seconds=8):
                stalls += 1
                if stalls >= 3:
                    raise RuntimeError(f"한화: 스크롤해도 다음 페이지 응답이 오지 않음 ({len(by_id)}/{expected})")
            else:
                stalls = 0
    items = [{
        "id": sid,
        "title": (r.get("rtNm") or "").strip(),
        "org": r.get("sdNm"),
        "url": DETAIL.format(sid),
        "posted": _d(r.get("rtAcptStrtDttm")),
        "due": _d(r.get("rtAcptEndDttm")),
        "raw": r,
    } for sid, r in by_id.items()]
    if not items:
        raise RuntimeError("한화: 공고 0건 (목록 파싱 실패 의심)")
    if expected is not None and len(items) < expected:
        raise RuntimeError(f"한화: 수집 {len(items)}건 < 표시 총계 {expected}건")
    return {"items": items, "expected": expected}
