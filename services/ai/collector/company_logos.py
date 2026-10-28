"""기업 DB의 단일 공식 홈페이지에서 로고·아이콘을 확보한다. 조회 API는 저장 파일만 제공한다."""
import hashlib
import http.client
import io
import ipaddress
import json
import os
import re
import socket
import ssl
import time
import unicodedata
from contextlib import contextmanager
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from PIL import Image

from . import db, net
from .config import USER_AGENT

MAX_BYTES = 2 * 1024 * 1024
BLOCKED_HOSTS = ("work24.go.kr", "saramin.co.kr", "jobkorea.co.kr", "wanted.co.kr", "greetinghr.com", "recruiter.co.kr")


def name_key(name):
    text = re.sub(r"\s", "", unicodedata.normalize("NFKC", name or ""))
    return re.sub(r"^(?:주식회사|\(주\))+|(?:주식회사|\(주\))+$", "", text).lower()


def origin(url):
    u = urlsplit(url)
    host = (u.hostname or "").encode("idna").decode("ascii").lower()
    if u.scheme != "https" or u.username or u.password or u.port not in (None, 443):
        raise ValueError("HTTPS 공개 홈페이지만 허용")
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host):
        raise ValueError("공개 도메인 필요")
    if host.endswith((".local", ".internal", ".localhost", ".test", ".invalid")):
        raise ValueError("내부 도메인 제외")
    if any(host == h or host.endswith("." + h) for h in BLOCKED_HOSTS):
        raise ValueError("채용 플랫폼 로고 제외")
    return "https://" + host


def public_ip(host):
    addresses = {item[4][0] for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}
    if not addresses or any(not ipaddress.ip_address(ip).is_global for ip in addresses):
        raise ValueError("비공개 주소 차단")
    return min(addresses)


class PinnedHTTPS(http.client.HTTPSConnection):
    """검증한 IP로 연결하며 원래 도메인으로 TLS 인증서를 검증한다."""
    def connect(self):
        ip = public_ip(self.host)
        raw = socket.create_connection((ip, self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except Exception:
            raw.close()
            raise


def fetch(url, limit=MAX_BYTES):
    """리다이렉트마다 공개 주소를 재검증하고 응답을 제한한다. 프록시·인증·쿠키를 쓰지 않는다."""
    initial = origin(url)
    for _ in range(4):
        if origin(url) != initial:
            raise ValueError("다른 호스트 리다이렉트 제외")
        u = urlsplit(url)
        net.throttle(url)
        con = PinnedHTTPS(u.hostname, timeout=8, context=ssl.create_default_context())
        try:
            con.request("GET", (u.path or "/") + ("?" + u.query if u.query else ""),
                        headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
            response = con.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader("Location")
                if not location:
                    raise ValueError("잘못된 리다이렉트")
                url = urljoin(url, location)
                continue
            data = response.read(limit + 1)
            if len(data) > limit:
                raise ValueError("응답 크기 초과")
            return response.status, response.getheader("Content-Type", ""), data, url
        finally:
            con.close()
    raise ValueError("리다이렉트 횟수 초과")


class LogoHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.logos, self.icons = [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "img" and re.search(r"logo|로고", " ".join(a.get(k) or "" for k in ("alt", "id", "class", "src")), re.IGNORECASE):
            self.logos.append(a.get("src", ""))
        if tag == "link" and any("icon" in rel for rel in (a.get("rel") or "").lower().split()):
            self.icons.append(a.get("href", ""))


def discover(homepage, get=fetch):
    """같은 공식 호스트의 로고·아이콘만 받는다. OG 배너·공고 본문 이미지는 로고로 간주하지 않는다."""
    base = origin(homepage)
    status, _, robot_data, robot_url = get(base + "/robots.txt", 65536)
    if origin(robot_url) != base or status >= 500 or status in (401, 403, 429):
        raise ValueError("robots 확인 불가")
    rules = net.parse_robots(robot_data.decode("utf-8", "replace")) if status == 200 else {}

    def permitted(url):
        u = urlsplit(url)
        return origin(url) == base and net.rules_allow(rules, (u.path or "/") + ("?" + u.query if u.query else ""))

    if not permitted(homepage):
        raise ValueError("홈페이지 수집 금지")
    status, ctype, body, final = get(homepage)
    # 다른 호스트로 이동하면 그 호스트의 robots 검증 없이 계속 수집하지 않는다.
    if status != 200 or origin(final) != base or "html" not in ctype.lower():
        raise ValueError("공식 홈페이지 확인 실패")
    parser = LogoHTML()
    parser.feed(body.decode("utf-8", "replace"))
    candidates = list(dict.fromkeys(parser.logos + parser.icons + ["/apple-touch-icon.png", "/favicon.ico"]))
    for candidate in candidates[:8]:
        try:
            url = urljoin(final, candidate)
            if not candidate or not permitted(url):
                continue
            status, ctype, body, target = get(url)
            if status != 200 or origin(target) != base or not ctype.lower().startswith("image/"):
                continue
            with Image.open(io.BytesIO(body)) as image:
                if image.width * image.height > 4_000_000 or min(image.size) < 16:
                    continue
                image.thumbnail((256, 256))
                output = io.BytesIO()
                image.convert("RGBA").save(output, format="PNG")
                return output.getvalue(), target
        except (ValueError, OSError, Image.DecompressionBombError):
            continue
    raise ValueError("사용 가능한 로고 없음")


def cache_dir(con):
    return Path(con.execute("PRAGMA database_list").fetchone()[2]).parent / "company_logos"


def read_manifest(directory):
    try:
        value = json.loads((directory / "index.json").read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


@contextmanager
def cache_lock(directory):
    """자동·수동 실행의 동시 갱신을 막는다. 프로세스 종료 시 OS가 잠금을 회수한다."""
    with (directory / "cache.lock").open("a+b") as lock:
        lock.seek(0, 2)
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            yield
        finally:
            lock.seek(0)
            if os.name == "nt":
                msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def run(con, *, get=fetch, limit=20, budget=60, clock=time.time):
    directory = cache_dir(con)
    directory.mkdir(parents=True, exist_ok=True)
    with cache_lock(directory):
        return _run(con, directory, get, limit, budget, clock)


def _run(con, directory, get, limit, budget, clock):
    manifest = read_manifest(directory)
    companies = {}
    for name, homepage in con.execute("SELECT name, homepage FROM companies WHERE homepage IS NOT NULL"):
        try:
            url = (homepage or "").strip()
            if not url.startswith(("http://", "https://")):
                url = "https://" + url
            url = "https://" + url.removeprefix("http://").removeprefix("https://")
            origin(url)
            companies.setdefault(name_key(name), set()).add(url)
        except (ValueError, UnicodeError):
            continue
    started = clock()
    owners = {}
    for name, homepages in companies.items():
        for homepage in homepages:
            owners.setdefault(origin(homepage), set()).add(name)
    result = {"attempted": 0, "stored": 0, "failed": 0, "ambiguous": 0}
    for name, homepages in sorted(companies.items()):
        if not name or len(homepages) != 1:
            result["ambiguous"] += 1
            continue
        homepage = next(iter(homepages))
        if len(owners[origin(homepage)]) != 1:
            result["ambiguous"] += 1
            continue
        old = manifest.get(name, {})
        ttl = 30 * 86400 if old.get("hash") and not old.get("failed") else 7 * 86400
        cached_file_exists = not old.get("hash") or (directory / f"{old['hash']}.png").is_file()
        if cached_file_exists and old.get("homepage") == homepage and started - old.get("checked", 0) < ttl:
            continue
        if result["attempted"] >= limit or clock() - started >= budget:
            break
        result["attempted"] += 1
        record = {"homepage": homepage, "checked": started}
        try:
            data, source = discover(homepage, get)
            key = hashlib.sha256(data).hexdigest()
            path = directory / f"{key}.png"
            temp = directory / f"{key}.tmp"
            temp.write_bytes(data)
            temp.replace(path)
            record.update(hash=key, source=source)
            result["stored"] += 1
        except (ValueError, OSError, http.client.HTTPException):
            # URL·예외 전문·HTML은 로그에 남기지 않는다. 실패는 다음 실행의 재시도 대상이다.
            result["failed"] += 1
            record["failed"] = True
            if old.get("homepage") == homepage and old.get("hash"):
                record.update(hash=old["hash"], source=old.get("source"))
        manifest[name] = record
    temp = directory / "index.tmp"
    temp.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    temp.replace(directory / "index.json")
    return result


def attach(con, items):
    """현재 기업 DB의 단일 홈페이지와 일치하는 저장 로고만 공고에 연결한다."""
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='companies'").fetchone():
        return
    directory = cache_dir(con)
    manifest = read_manifest(directory)
    homes = {}
    owners = {}
    for name, homepage in con.execute("SELECT name, homepage FROM companies WHERE homepage IS NOT NULL"):
        homes.setdefault(name_key(name), set()).add((homepage or "").strip().removeprefix("https://").removeprefix("http://"))
        try:
            owners.setdefault(origin("https://" + (homepage or "").strip().removeprefix("https://").removeprefix("http://")), set()).add(name_key(name))
        except (ValueError, UnicodeError):
            continue
    for item in items:
        name = name_key(item["companyName"])
        entry = manifest.get(name, {})
        key = entry.get("hash", "")
        expected = entry.get("homepage", "").removeprefix("https://")
        if (homes.get(name) == {expected} and owners.get(origin(entry["homepage"])) == {name}
                and re.fullmatch(r"[0-9a-f]{64}", key) and (directory / f"{key}.png").is_file()):
            item["logoUrl"] = f"/api/v1/company-logos/{key}.png"


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="공식 홈페이지 기업 로고 확보")
    parser.add_argument("--limit", type=int, default=20)
    parser.add_argument("--budget", type=int, default=60)
    args = parser.parse_args()
    if args.limit < 1 or args.budget < 1:
        parser.error("limit과 budget은 양수여야 합니다")
    with db.connect() as connection:
        print(run(connection, limit=args.limit, budget=args.budget))
