"""공고 원문을 브라우저 없이 그대로 가져온다 (HTTP + HTML 파싱).

화면을 찍지 않고 원래 공고의 HTML과 원본 이미지 주소를 그대로 쓴다. 이미지는 회사가 올린 원본 파일이라
잘리지 않고 원래 해상도로 보인다. 공고 하나에 0.1~0.3초로, 브라우저(공고당 수 초)보다 훨씬 빠르다.

- 고용24: 다른 사이트(사람인·잡코리아 등)의 공고를 iframe으로 싣는다 → iframe 주소의 원래 공고를 가져온다.
  robots.txt가 그 주소를 막았거나 iframe이 없으면(고용24 자체 공고) 고용24 본문 영역을 쓴다.
- 잡알리오: 상세 페이지의 공고 내용 탭.
- 그리팅 회사 채용 사이트: 공고 화면 HTML에 실린 본문 데이터(__NEXT_DATA__).
- 그 밖의 출처는 None을 돌려주고, details가 브라우저로 원문을 읽는다 (화면을 그리는 자바스크립트가 필요한 사이트).

여기서 돌려주는 HTML은 아직 정화 전이다. details.sanitize를 거쳐 저장한다.
"""
import json
import re
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup

from . import net

# 원래 공고가 아닌 iframe (광고·통계·담당자 정보 등)
IGNORED_IFRAME = ("googletagmanager.com", "empChargerInquiryView", "youtube.com", "map.")
# 고용24 본문에서 공고가 아닌 구획의 제목
WORK24_EXTRA_SECTIONS = ("채용 담당자", "빅데이터 추천 정보", "진행 중인 다른 채용공고", "인증기관 정보", "입사지원 현황")


class NotHandled(Exception):
    """이 출처는 HTTP만으로 원문을 가져올 수 없다 → 브라우저로 읽는다."""


def _soup(url):
    r = net.get(url)
    r.raise_for_status()
    # 일부 사이트는 문자 집합을 밝히지 않아 httpx 추측이 틀린다 → 바이트를 lxml에 맡긴다
    return BeautifulSoup(r.content, "lxml"), str(r.url)


def _absolutize(el, base):
    """상대 주소의 이미지·링크를 원래 사이트 기준 절대 주소로 바꾼다 (정화 단계가 http(s)만 남기므로)."""
    for img in el.find_all("img"):
        src = img.get("src") or img.get("data-src") or img.get("data-original")
        if src:
            img["src"] = urljoin(base, src.strip())
    for a in el.find_all("a"):
        if a.get("href"):
            a["href"] = urljoin(base, a["href"].strip())
    return el


def _body(url):
    soup, final = _soup(url)
    body = soup.body or soup
    return str(_absolutize(body, final))


def _work24(url):
    soup, final = _soup(url)
    area = soup.select_one("div.cont_wrap_area") or soup.select_one("#contents")
    if area is None:
        raise NotHandled("고용24 본문 영역 없음")
    for frame in area.find_all("iframe"):
        src = urljoin(final, (frame.get("src") or "").replace("&amp;", "&"))
        if not src.startswith("http") or any(k in src for k in IGNORED_IFRAME):
            continue
        parsed = urlparse(src)
        if parsed.netloc.endswith("work24.go.kr"):
            continue
        # 공고가 아니라 사이트 첫 화면을 싣는 경우가 있다 (사회보장정보원 공고: http://ceu.ssis.go.kr) → 고용24 본문을 쓴다
        if parsed.path in ("", "/") and not parsed.query:
            continue
        if net.allowed(src):
            return _body(src)
        # 원래 공고 사이트가 직접 수집을 막았다 → 열지 않고 고용24 요약을 쓴다
        break
    for frame in area.find_all("iframe"):
        frame.decompose()
    # 탭 메뉴와 공고가 아닌 구획(담당자 정보·추천 공고)을 뺀다
    for tab in area.select(".tab_fiexd_wrap, .newScrollTab"):
        tab.decompose()
    for heading in area.find_all(["h2", "h3", "h4", "strong"]):
        if heading.get_text(strip=True) in WORK24_EXTRA_SECTIONS:
            block = heading.find_parent("div", class_=lambda c: c and "mt" in " ".join(c)) or heading.parent
            block.decompose()
    return str(_absolutize(area, final))


def _alio(url):
    soup, final = _soup(url)
    tab = soup.select_one("#tab-1") or soup.select_one(".tab-content")
    if tab is None:
        raise NotHandled("잡알리오 본문 탭 없음")
    return str(_absolutize(tab, final))


def _greeting(url):
    """그리팅 회사 채용 사이트: 공고 화면 HTML의 __NEXT_DATA__ 안 getOpeningById 응답에 본문(openingsInfo.detail)이 있다.
    브라우저로 그리면 공고당 수 초라 426건이 한 시간 넘게 걸렸다."""
    page = net.get(url).text
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', page, re.DOTALL)
    if not m:
        raise NotHandled("그리팅 __NEXT_DATA__ 없음")
    for query in json.loads(m.group(1)).get("props", {}).get("pageProps", {}).get("dehydratedState", {}).get("queries", []):
        if "getOpeningById" in (query.get("queryKey") or []):
            detail = (((query.get("state") or {}).get("data") or {}).get("data") or {}).get("openingsInfo", {}).get("detail")
            if detail:
                return detail
    raise NotHandled("그리팅 공고 본문 없음")


HANDLERS = {"work24": _work24, "alio_web": _alio, "alio_api": _alio, "alio_gap": _alio, "greeting": _greeting}


def fetch(source, url):
    """원문 HTML(정화 전). 이 출처를 HTTP로 처리하지 않으면 NotHandled."""
    handler = HANDLERS.get(source.split(":")[0])
    if handler is None:
        raise NotHandled(source)
    return handler(url)
