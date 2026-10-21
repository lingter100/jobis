"""포스코그룹 채용 (recruit.posco.com) — 수집 차단(robots.txt).

공식 그룹 채용 사이트는 recruit.posco.com (/h22a01-front/). 예전 주소 gorecruit.posco.net / gorecruit.posco.co.kr 은
DNS가 없다(2026-10-04 확인). recruit.posco.com/robots.txt 는
    User-agent: *      Disallow: /
    User-agent: Yeti   Allow: /
로 네이버 검색 로봇 외 모든 수집기를 막는다. 규칙상 페이지를 열지 않는다.
실행할 때마다 robots.txt를 다시 확인하고, 막혀 있으면 예외를 던진다(무음 0건 금지).
robots가 풀리면 이 예외가 '수집기 미구현'으로 바뀌어 사람이 다시 들여다보게 된다.
"""
from ... import net
from . import base

SITE = {
    "key": "posco",
    "name": "포스코",
    "home": "https://recruit.posco.com/h22a01-front/",
    "notes": "robots.txt가 전체 차단(Yeti만 허용) → 수집하지 않음, 매 실행 robots만 재확인",
}

HOME = SITE["home"]


def collect(page):
    if not base.robots_ok(HOME):
        raise net.Disallowed(f"posco: robots.txt가 {HOME} 수집을 막음 (User-agent: * Disallow: /) — 차단으로 보고")
    raise NotImplementedError("posco: robots.txt 차단이 풀림 — 목록 수집 로직을 새로 만들어야 함")
