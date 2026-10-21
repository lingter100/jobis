"""그룹 채용 사이트 플러그인 공통 도구.

플러그인 규칙 (collector/sources/groups/<key>.py):
    SITE = {"key": "samsung", "name": "삼성", "home": "https://...", "notes": "수집 방식 한 줄"}
    def collect(page) -> dict:
        return {"items": [ {"id": str, "title": str, "org": str|None, "url": str|None,
                            "posted": "YYYY-MM-DD"|None, "due": "YYYY-MM-DD"|None, "raw": dict}, ... ],
                "expected": int|None}   # 사이트 화면/응답에 표시된 진행 중 공고 총계(알 수 있으면 반드시)

지켜야 할 것:
- 요청 전 robots_ok(url) 확인. robots가 막은 주소(목록 API 호스트 포함)는 직접 호출하지 않는다.
  허용된 페이지를 브라우저로 열고, 페이지가 스스로 받아오는 응답만 capture()로 읽는다.
- 진행 중 공고를 "전부" 가져온다. 페이지 넘김·더보기 처리. 받은 수 < expected 면 예외를 던진다.
- 목록 응답을 못 받으면 빈 결과를 돌려주지 말고 예외를 던진다 (무음 0건 금지).
- 같은 호스트 요청은 throttle(url)로 1초 이상 간격.
"""
import json
import re
from contextlib import contextmanager

from ... import net


def robots_ok(url: str) -> bool:
    return net.allowed(url)


def throttle(url: str):
    net.throttle(url)


@contextmanager
def capture(page, url_pattern: str, method: str | None = None):
    """페이지가 받아오는 응답 중 url에 패턴이 들어간 JSON 응답을 모은다. 사용: with capture(pg, 'api/list') as got: ..."""
    got = []
    pat = re.compile(url_pattern)

    def onresp(r):
        if pat.search(r.url) and (method is None or r.request.method == method):
            try:
                got.append({"url": r.url, "method": r.request.method, "req": r.request.post_data, "json": r.json()})
            except Exception:
                pass
    page.on("response", onresp)
    try:
        yield got
    finally:
        page.remove_listener("response", onresp)


def goto(page, url: str, timeout=60000):
    if not robots_ok(url):
        raise net.Disallowed(url)
    throttle(url)
    try:
        page.goto(url, wait_until="networkidle", timeout=timeout)
    except Exception:
        page.goto(url, wait_until="domcontentloaded", timeout=timeout)
    check_final(page)
    page.wait_for_timeout(1000)


def check_final(page):
    """리다이렉트로 robots.txt가 막은 주소에 도착했으면 그 페이지는 쓰지 않는다."""
    if page.url.startswith("http") and not robots_ok(page.url):
        page.goto("about:blank")
        raise net.Disallowed(f"redirected to disallowed {page.url}")


def wait_for(page, cond, seconds=15):
    for _ in range(int(seconds * 2)):
        if cond():
            return True
        page.wait_for_timeout(500)
    return False


def next_data(html: str):
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    return json.loads(m.group(1)) if m else None


def jsonld_jobpostings(html: str):
    out = []
    for blk in re.findall(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S):
        try:
            d = json.loads(blk)
        except json.JSONDecodeError:
            continue
        for x in d if isinstance(d, list) else [d]:
            if isinstance(x, dict) and x.get("@type") == "JobPosting":
                out.append(x)
    return out
