"""GS칼텍스 채용 (recruit.gscaltex.com) — 수집 차단(robots.txt).

공식 채용 사이트는 recruit.gscaltex.com 이고, 회사 홈페이지의 채용공고 메뉴
(www.gscaltex.com/kr/Recruit/RecruitmentNotice)도 이 사이트로 302 리다이렉트한다. recruit.gscaltex.com/robots.txt 는
NaverBot·Yeti·Googlebot·Daumoa·NateBot 만 Allow 하고 'User-agent: * Disallow: /' 로 나머지를 막는다.
규칙상 페이지를 열지 않는다(리다이렉트로 들어가게 되는 www 쪽 채용공고 메뉴도 열지 않는다).
실행할 때마다 robots.txt를 다시 확인하고, 막혀 있으면 예외를 던진다(무음 0건 금지).
"""
from ... import net
from . import base

SITE = {
    "key": "gscaltex",
    "name": "GS칼텍스",
    "home": "https://recruit.gscaltex.com/",
    "notes": "robots.txt가 검색엔진 외 전체 차단 → 수집하지 않음, 매 실행 robots만 재확인",
}

HOME = SITE["home"]


def collect(page):
    if not base.robots_ok(HOME):
        raise net.Disallowed(f"gscaltex: robots.txt가 {HOME} 수집을 막음 (User-agent: * Disallow: /, 검색엔진만 허용) — 차단으로 보고")
    raise NotImplementedError("gscaltex: robots.txt 차단이 풀림 — 목록 수집 로직을 새로 만들어야 함")
