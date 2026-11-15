"""예의 바른 HTTP: 호스트별 robots.txt 준수 + 최소 요청 간격.

robots.txt 해석은 RFC 9309를 따른다.
- 우리 User-Agent 제품 토큰(JobCoverageResearch)과 맞는 그룹이 있으면 그것을, 없으면 '*' 그룹을 쓴다.
- 경로에 맞는 규칙 중 가장 긴(구체적인) 규칙을 적용하고, 길이가 같으면 Allow가 이긴다. '*'와 '$' 지원.
- robots.txt가 4xx(없음·접근 불가)면 제한 없음, 5xx·연결 실패면 전부 금지(보수적으로).
파이썬 표준 RobotFileParser는 위에서부터 처음 맞는 규칙을 써서 표준과 결과가 다를 수 있어 쓰지 않는다.
"""
import re
import threading
import time
from urllib.parse import urlparse, unquote

import httpx

from .config import USER_AGENT, MIN_INTERVAL_SEC

PRODUCT = USER_AGENT.split("/")[0].lower()
_robots: dict[str, object] = {}
_last: dict[str, float] = {}
from .public_network import PublicTransport, UnsafeAddress, validate_url

_client = httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=False,
                       transport=PublicTransport(), trust_env=False)

ALLOW_ALL, DISALLOW_ALL = "ALLOW_ALL", "DISALLOW_ALL"


class Disallowed(Exception):
    pass


def parse_robots(text: str):
    """그룹별 규칙 목록을 돌려준다: {agent(lower): [(allow:bool, pattern), ...]}"""
    groups, agents, rules, last_was_agent = {}, [], [], False
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        k, v = k.strip().lower(), v.strip()
        if k == "user-agent":
            if not last_was_agent and agents:
                for a in agents:
                    groups.setdefault(a, []).extend(rules)
                agents, rules = [], []
            agents.append(v.lower())
            last_was_agent = True
        elif k in ("allow", "disallow"):
            last_was_agent = False
            if v or k == "allow":
                rules.append((k == "allow", v))
        else:
            last_was_agent = False
    for a in agents:
        groups.setdefault(a, []).extend(rules)
    return groups


def _match_len(pattern: str, path: str):
    if not pattern:
        return None
    rx = "^" + re.escape(pattern).replace(r"\*", ".*")
    if rx.endswith(r"\$"):
        rx = rx[:-2] + "$"
    return len(pattern) if re.match(rx, path) else None


def rules_allow(groups, path: str) -> bool:
    rules = None
    for agent, r in groups.items():
        if agent != "*" and agent and agent in PRODUCT:
            rules = r
            break
    if rules is None:
        rules = groups.get("*", [])
    best_len, best_allow = -1, True
    for allow, pat in rules:
        n = _match_len(pat, path)
        if n is not None and (n > best_len or (n == best_len and allow)):
            best_len, best_allow = n, allow
    return best_allow


robots_fetch_errors: dict[str, str] = {}  # 받지 못한 robots.txt (보고서에서 '진짜 차단'과 구분)


def _fetch_robots(base: str):
    """robots.txt를 받아 해석. 연결이 간헐적으로 끊기는 서버가 있어 간격을 두고 최대 4번 시도한다.
    끝내 못 받으면 보수적으로 전부 금지하고 이유를 남긴다."""
    last_err = None
    for attempt in range(4):
        if attempt:
            time.sleep(2 * attempt)
        try:
            r = _request("GET", base + "/robots.txt", check_robots=False)
            status, ctype, text = r.status_code, r.headers.get("content-type", ""), r.text
        except httpx.HTTPError as e:
            # DNS 검증을 우회하는 urllib/curl 예비 연결은 사용하지 않는다.
            last_err = type(e).__name__
            continue
        if 400 <= status < 500:
            return ALLOW_ALL
        if status >= 500:
            last_err = f"HTTP {status}"
            continue
        if "text/html" in ctype and "<html" in text[:500].lower():
            return ALLOW_ALL  # robots.txt 대신 앱 HTML을 돌려주는 사이트 = 파일 없음
        return parse_robots(text)
    robots_fetch_errors[base] = last_err or "unknown"
    return DISALLOW_ALL


def allowed(url: str) -> bool:
    try:
        validate_url(url)
    except UnsafeAddress:
        return False
    u = urlparse(url)
    base = f"{u.scheme}://{u.netloc}"
    if base not in _robots:
        try:
            _robots[base] = _fetch_robots(base)
        except UnsafeAddress:
            return False
    rp = _robots[base]
    if rp == ALLOW_ALL:
        return True
    if rp == DISALLOW_ALL:
        return False
    path = unquote(u.path or "/") + (("?" + u.query) if u.query else "")
    return rules_allow(rp, path)


_lock = threading.Lock()


def throttle(url: str):
    """같은 호스트 요청 간격 보장 (여러 스레드에서 불러도 안전)."""
    host = urlparse(url).netloc
    while True:
        with _lock:
            wait = _last.get(host, 0) + MIN_INTERVAL_SEC - time.time()
            if wait <= 0:
                _last[host] = time.time()
                return
        time.sleep(wait)


def _request(method, url, *, params=None, data=None, check_robots=True):
    validate_url(url)
    request = _client.build_request(method, url, params=params, data=data)
    history = []
    for hop in range(_client.max_redirects + 1):
        target = str(request.url)
        validate_url(target)
        if check_robots and not allowed(target):
            raise Disallowed("robots.txt 수집 차단")
        throttle(target)
        # robots 응답에서 받은 쿠키도 같은 출처 요청에 반영한다.
        request.headers.pop("cookie", None)
        _client.cookies.set_cookie_header(request)
        response = _client.send(request, follow_redirects=False, auth=None)
        response.history = list(history)
        if response.next_request is None:
            return response
        history.append(response)
        following = response.next_request
        response.close()
        if hop == _client.max_redirects:
            raise httpx.TooManyRedirects("수집 리다이렉트 한도 초과", request=request)
        # HTTPX가 계산한 메서드·본문·Host·쿠키·교차 출처 인증 제거를 보존한다.
        request = following


def get(url: str, params=None, check_robots=True) -> httpx.Response:
    return _request("GET", url, params=params, check_robots=check_robots)


def post(url: str, data=None, check_robots=True) -> httpx.Response:
    return _request("POST", url, data=data, check_robots=check_robots)
