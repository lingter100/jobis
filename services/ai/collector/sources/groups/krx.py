"""한국거래소 채용 (info.krx.co.kr) — 수집 차단(robots.txt).

대표 홈페이지 www.krx.co.kr 메뉴의 '채용공고'는 info.krx.co.kr/contents/KRX/04/04020000/KRX04020000.jsp 로 연결되고,
채용 공고 목록은 그 호스트에만 있다(공고 안내 사이트들도 같은 주소를 접수처로 안내). info.krx.co.kr/robots.txt 는
    User-Agent : *     Disallow : /
로 모든 수집기를 막는다. 규칙상 페이지를 열지 않는다. www.krx.co.kr 은 robots.txt 가 없지만 목록이 없고
메뉴 링크만 있다. 실행할 때마다 robots.txt를 다시 확인하고, 막혀 있으면 예외를 던진다(무음 0건 금지).
"""
from ... import net
from . import base

SITE = {
    "key": "krx",
    "name": "한국거래소",
    "home": "https://info.krx.co.kr/contents/KRX/04/04020000/KRX04020000.jsp?pageCount=1",
    "notes": "채용공고가 있는 info.krx.co.kr 을 robots.txt가 전체 차단 → 수집하지 않음, 매 실행 robots만 재확인",
}

LIST_URL = SITE["home"]


def collect(page):
    if not base.robots_ok(LIST_URL):
        raise net.Disallowed(f"krx: robots.txt가 {LIST_URL} 수집을 막음 (info.krx.co.kr: User-Agent * Disallow /) — 차단으로 보고")
    raise NotImplementedError("krx: robots.txt 차단이 풀림 — 목록 수집 로직을 새로 만들어야 함")
