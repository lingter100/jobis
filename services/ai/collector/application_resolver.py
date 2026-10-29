"""공고 원문의 실제 지원처 추적. 기업별 ID 없이 출처별 공개 형식을 해석한다."""

import http.client
import ipaddress
import json
import re
import ssl
import threading
import time
from contextlib import closing
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit, urlunsplit

from bs4 import BeautifulSoup

from . import db, net
from .company_logos import PinnedHTTPS, name_key
from .config import USER_AGENT

VERSION = 2
HUBS = {
    "www.work24.go.kr",
    "job.alio.go.kr",
    "alio.go.kr",
    "www.alio.go.kr",
    "demoday.co.kr",
    "www.demoday.co.kr",
    "www.catch.co.kr",
    "catch.co.kr",
}
PLATFORMS = {
    "www.wanted.co.kr",
    "wanted.co.kr",
    "www.rallit.com",
    "rallit.com",
    "www.jobkorea.co.kr",
    "www.saramin.co.kr",
}
_ROBOTS = {}


def cached_allowed(url):
    """같은 수집기 User-Agent로 확인한 유효한 robots 판정만 재사용한다."""
    from urllib.parse import unquote
    parsed = urlsplit(public_url(url))
    old = _ROBOTS.get('https://' + parsed.netloc)
    if not old or time.time() - old[0] > 3600:
        return None
    return net.rules_allow(old[1], unquote(parsed.path) + ('?' + parsed.query if parsed.query else ''))


def public_url(url):
    u = urlsplit(url)
    host = (u.hostname or "").encode("idna").decode("ascii").lower()
    if u.scheme != "https" or u.username or u.password or u.port not in (None, 443) or re.search(r"[\x00-\x20\\]", url):
        raise ValueError("공개 HTTPS 주소만 허용")
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host) or host.endswith(
        (".local", ".internal", ".localhost", ".test", ".invalid")
    ):
        raise ValueError("공개 호스트 필요")
    try:
        if not ipaddress.ip_address(host).is_global:
            raise ValueError("사설 주소 제외")
    except ValueError:
        if re.fullmatch(r"[0-9.]+", host):
            raise
    query = "" if host in {"www.wanted.co.kr", "wanted.co.kr"} and re.fullmatch(r"/wd/[0-9]+", u.path) else u.query
    return urlunsplit(("https", host, u.path or "/", query, ""))


def _once(url, limit=2 * 1024 * 1024):
    u = urlsplit(public_url(url))
    net.throttle(url)
    con = PinnedHTTPS(u.hostname, timeout=8, context=ssl.create_default_context())
    try:
        path = quote(u.path or "/", safe="/%:@!$&()*+,;=-._~") + (
            "?" + quote(u.query, safe="=&%/:?@!$()*+,;~-._") if u.query else ""
        )
        con.request("GET", path, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
        r = con.getresponse()
        if r.status in (301, 302, 303, 307, 308):
            return r.status, b"", r.getheader("Location")
        body = r.read(limit + 1)
        if len(body) > limit:
            raise ValueError("원문 크기 초과")
        return r.status, body, None
    finally:
        con.close()


def page(url):
    for _ in range(4):
        url = public_url(url)
        u = urlsplit(url)
        base = "https://" + u.netloc
        old = _ROBOTS.get(base)
        if not old or time.time() - old[0] > 3600:
            robot = base + "/robots.txt"
            for _ in range(4):
                status, body, location = _once(robot, 65536)
                if status not in (301, 302, 303, 307, 308):
                    break
                robot = public_url(urljoin(robot, location or ""))
            else:
                raise ValueError("robots 이동 초과")
            if status >= 500 or status == 429:
                raise PermissionError("robots 확인 불가")
            rules = net.parse_robots(body.decode("utf-8", "replace")) if status == 200 else {}
            _ROBOTS[base] = (time.time(), rules)
        else:
            rules = old[1]
        from urllib.parse import unquote

        if not net.rules_allow(rules, unquote(u.path) + ("?" + u.query if u.query else "")):
            raise PermissionError("원문 수집 제한")
        status, body, location = _once(url)
        if status in (301, 302, 303, 307, 308):
            url = public_url(urljoin(url, location or ""))
            continue
        if status in (401, 403, 429):
            raise PermissionError("원문 접근 제한")
        if status != 200:
            raise ValueError("원문 응답 실패")
        return body, url
    raise ValueError("페이지 이동 초과")


def candidates(body, url):
    soup = BeautifulSoup(body, "html.parser")
    host = urlsplit(url).hostname
    found = []
    if host in {"www.catch.co.kr", "catch.co.kr"}:
        text = body.decode("utf-8", "replace")
        for match in re.finditer(r'(?:\.ApplyURL|["\x27]ApplyURL["\x27])\s*[:=]\s*("(?:\\.|[^"\\])*")', text):
            found.append(json.loads(match[1]))
    if host in {"demoday.co.kr", "www.demoday.co.kr"}:
        text = body.decode("utf-8", "replace").replace('\\"', '"')
        for match in re.finditer(r'"application_url"\s*:\s*("(?:\\.|[^"\\])*")', text):
            found.append(json.loads(match[1]))
    for a in soup.select("a"):
        label = re.sub(r"\s+", "", a.get_text(" ", strip=True))
        if not re.search(
            r"(?:지원하기|지원서작성|채용지원바로가기|채용사이트바로가기|채용정보제공사이트바로가기|접수하기)$", label
        ):
            continue
        href = a.get("href", "")
        if href.startswith(("https://", "http://", "/")):
            found.append(urljoin(url, href))
        onclick = a.get("onclick", "")
        match = re.fullmatch(r"\s*f_goMove\(['\"](https?://[^'\"]+)['\"]\);?\s*", onclick)
        if match:
            found.append(match[1])
    if host in {"job.alio.go.kr", "alio.go.kr", "www.alio.go.kr"}:
        found.extend(a["href"] for a in soup.select(".infoLink a[href]"))
    values = []
    for target in found:
        try:
            target = public_url(target.replace("http://", "https://", 1))
            if target != public_url(url) and target not in values:
                values.append(target)
        except (ValueError, TypeError):
            continue
    return values


def is_listing(url):
    path = urlsplit(url).path
    return path.rstrip("/").rsplit("/", 1)[-1].lower() in {
        "",
        "index",
        "index.do",
        "index.html",
        "home",
        "main",
        "jobs",
        "recruit",
        "careers",
        "list",
        "login",
        "signin",
        "auth",
    } or bool(re.search(r"/(?:company|CompSummary)(?:/|$)", path, re.IGNORECASE))


def title_terms(title, company):
    title = (title or "").replace(company or "", "")
    common = {"채용", "공고", "공채", "직원", "모집", "신입", "경력", "채용공고", "정규직", "계약직", "주식회사"}
    return {
        t.lower()
        for t in re.findall(r"[A-Za-z가-힣]{2,}", title)
        if t not in common and not (len(company or "") >= 5 and t.endswith(company[-4:]))
    }


def matching_job_links(soup, url, title, company):
    terms = title_terms(title, company)
    if len(terms) < 2:
        return []
    matches = []
    for a in soup.select("a[href]"):
        label = name_key(a.get_text(" ", strip=True))
        if not all(name_key(term) in label for term in terms):
            continue
        try:
            target = public_url(urljoin(url, a["href"]))
        except (ValueError, TypeError):
            continue
        if urlsplit(target).hostname == urlsplit(url).hostname and not is_listing(target):
            matches.append(target)
    return list(dict.fromkeys(matches))


def resolve(url, company, *, title="", aliases=(), read=page, clock=time.time):
    initial = public_url(url)
    current = initial
    chain = []
    proof = None
    labels = [value for value in [company, *aliases] if len(name_key(value)) >= 2]
    result = {"version": VERSION, "sourceUrl": initial, "checkedAt": clock(), "status": "review"}
    if len(name_key(company)) < 2 or not labels or company in {"회사명 미표기", "기관명 미표기"}:
        return dict(result, reason="기업명 확인 필요", chain=[])
    try:
        for _ in range(5):
            if current in chain:
                raise ValueError("지원 링크 순환")
            body, final = read(current)
            final = public_url(final)
            chain.append(current)
            soup = BeautifulSoup(body, "html.parser")
            text = soup.get_text(" ", strip=True)
            host = urlsplit(final).hostname
            if re.search(r"지원서\s*접수가\s*마감|채용이\s*마감|접수\s*마감된\s*공고", text) or urlsplit(
                final
            ).path.endswith("/invalid"):
                return dict(result, status="closed", targetUrl=current, chain=chain)
            if host not in HUBS:
                if is_listing(final):
                    if len(chain) == 1 and not any(name_key(label) in name_key(text) for label in labels):
                        return dict(result, status="review", reason="기업 채용 목록 불일치", chain=chain)
                    links = matching_job_links(soup, final, title, company)
                    if len(links) == 1:
                        current = links[0]
                        proof = final
                        continue
                    return dict(result, status="review", reason="개별 모집 공고 추가 탐색 필요", chain=chain)
                if len(chain) == 1 and not any(name_key(label) in name_key(text) for label in labels):
                    return dict(result, status="review", reason="접수 페이지 기업명 미확인", chain=chain)
                return dict(
                    result, status="platform" if host in PLATFORMS else "resolved", targetUrl=final, chain=chain
                )
            # 허브 원문에서는 기업명이 실제 표시되는 공고만 따라간다.
            structured = []
            for node in soup.select('script[type="application/ld+json"]'):
                try:
                    value = json.loads(node.get_text())
                except ValueError:
                    continue
                for row in value if isinstance(value, list) else [value]:
                    if isinstance(row, dict) and row.get("@type") == "JobPosting":
                        org = row.get("hiringOrganization") or {}
                        structured.append(org.get("name", "") if isinstance(org, dict) else "")
            identity_ok = (
                any(name_key(name) == name_key(label) for name in structured for label in labels)
                if structured
                else any(name_key(label) in name_key(text) for label in labels)
            )
            if not identity_ok:
                return dict(result, status="review", reason="기업명 불일치", chain=chain)
            links = candidates(body, final)
            if len(links) != 1:
                offline = bool(re.search(r"접수\s*방법.{0,120}(?:방문|우편|이메일|전자우편)", text))
                return dict(result, status="offline" if not links and offline else "review", chain=chain)
            proof = final
            current = links[0]
        return dict(result, status="review", reason="지원 링크 단계 초과", chain=chain)
    except PermissionError:
        if proof and urlsplit(current).hostname not in HUBS and not is_listing(current):
            return dict(
                result, status="located", targetUrl=current, evidenceUrl=proof, accessStatus="blocked", chain=chain
            )
        return dict(result, status="blocked", chain=chain)
    except ValueError:
        return dict(result, status="error", chain=chain)
    except (OSError, http.client.HTTPException):
        if proof and urlsplit(current).hostname not in HUBS and not is_listing(current):
            return dict(
                result, status="located", targetUrl=current, evidenceUrl=proof, accessStatus="error", chain=chain
            )
        return dict(result, status="error", chain=chain)


def stored(raw):
    value = raw.get("applicationResolution") if isinstance(raw, dict) else None
    if not isinstance(value, dict) or value.get("version") != VERSION:
        return None
    if value.get("status") not in {
        "resolved",
        "platform",
        "located",
        "closed",
        "offline",
        "review",
        "blocked",
        "error",
    }:
        return None
    if not isinstance(value.get("checkedAt"), (int, float)):
        return None
    if "nextCheckAt" in value and not isinstance(value["nextCheckAt"], (int, float)):
        return None
    if "attempts" in value and (not isinstance(value["attempts"], int) or value["attempts"] < 0):
        return None
    return value


def destination(raw, fallback):
    value = stored(raw)
    if value and value.get("status") in {"resolved", "platform", "located", "closed"}:
        try:
            return public_url(value["targetUrl"])
        except (KeyError, ValueError, TypeError):
            pass
    return fallback


def reusable_proof(source, sid, company, url):
    """이미 원문을 검토한 정확한 직무 근거만 재사용한다. 새 기업 목록을 추가하지 않는다."""
    from .application_links import records

    if len(name_key(company)) < 2 or company in {"회사명 미표기", "기관명 미표기"}:
        return None
    row = records().get(f"{source}-{sid}-1")
    if row and name_key(row["companyName"]) == name_key(company):
        return {
            "targetUrl": row["applyUrl"],
            "evidenceUrl": row["evidenceUrl"],
            "evidenceType": "reviewed_source",
            "accessStatus": "unconfirmed",
        }
    provider = None
    identifier = None
    if source.startswith("group:"):
        provider = source.split(":", 1)[1]
        identifier = sid
    elif source == "public_resolution":
        match = re.fullmatch(r"group:([a-z0-9_]+)-(.+)-1", sid)
        if match:
            provider, identifier = match.groups()
    if not provider or not re.fullmatch(r"[a-z0-9_]+", provider):
        return None
    try:
        import importlib

        module = importlib.import_module("collector.sources.groups." + provider)
        template = getattr(module, "DETAIL", None)
        if not isinstance(template, str) or template.count("{}") != 1:
            return None
        canonical = public_url(template.format(identifier))
        if canonical != public_url(url):
            return None
        return {
            "targetUrl": canonical,
            "evidenceUrl": module.SITE["home"],
            "evidenceType": "collector_contract",
            "accessStatus": "unconfirmed",
        }
    except (ImportError, AttributeError, KeyError, ValueError):
        return None


def collect(con, *, ids=None, limit=10, budget=30, read=page, clock=time.time, force=False):
    start = clock()
    stats = {"checked": 0, "resolved": 0, "deferred": 0}
    selected = set(ids) if ids else None
    rows = con.execute("SELECT id,source,source_id,org,url,raw FROM postings ORDER BY last_seen DESC").fetchall()
    titles = {row[0]: row[1] for row in con.execute("SELECT id,title FROM postings")}
    pending = []
    for row in rows:
        rid, source, sid, org, url, text = row
        if selected is not None and rid not in selected:
            continue
        try:
            raw = json.loads(text or "{}")
        except ValueError:
            raw = {}
        if not isinstance(raw, dict):
            continue
        url = url or raw.get("url")
        if not url and source == "demoday":
            url = "https://demoday.co.kr/recruits/" + sid
        if not url:
            continue
        old = stored(raw)
        ttl = 60 if old and old.get("status") in {"blocked", "error", "review", "located"} else 86400
        next_check = old.get("nextCheckAt", old.get("checkedAt", 0) + ttl) if old else 0
        if old and not force and start < next_check:
            continue
        followup = bool(old and old.get("status") in {"review", "blocked", "error", "located"})
        pending.append((0 if followup else 1, old.get("checkedAt", 0) if old else 0, row, url))
    from itertools import zip_longest

    ordered = sorted(pending, key=lambda value: (value[0], value[1]))
    due = [value for value in ordered if value[0] == 0]
    fresh = [value for value in ordered if value[0] == 1]
    scheduled = [value for pair in zip_longest(due, fresh) for value in pair if value is not None]
    for _, _, row, url in scheduled:
        if stats["checked"] >= limit or clock() - start >= budget:
            break
        rid, source, sid, org, _, _ = row
        try:
            from .employer_homepages import labels_for

            result = resolve(url, org, title=titles.get(rid, ""), aliases=labels_for(con, org), read=read, clock=clock)
            if result["status"] in {"review", "blocked", "error"}:
                terms = title_terms(titles.get(rid, ""), org)
                alternatives = []
                if len(terms) >= 2 and len(name_key(org)) >= 2:
                    for other in rows:
                        if other[0] == rid or name_key(other[3]) != name_key(org):
                            continue
                        other_terms = title_terms(titles.get(other[0], ""), org)
                        if (
                            len(terms & other_terms) < 2
                            or len(terms & other_terms) / max(len(terms | other_terms), 1) < 0.8
                        ):
                            continue
                        if other[4] and other[4] != url:
                            alternatives.append(other)
                found = []
                for other in alternatives[:2]:
                    alternative = resolve(
                        other[4],
                        org,
                        title=titles.get(other[0], ""),
                        aliases=labels_for(con, org),
                        read=read,
                        clock=clock,
                    )
                    if alternative["status"] in {"resolved", "platform", "located", "closed"}:
                        found.append((other, alternative))
                if found and len({item[1].get("targetUrl") for item in found}) == 1:
                    other, result = found[0]
                    result = dict(result, sourceUrl=url, alternativeSourceUrl=other[4], alternativeRowId=other[0])
        except (ValueError, TypeError):
            result = {"version": VERSION, "status": "review", "checkedAt": clock()}
        if result["status"] in {"review", "blocked", "error"}:
            evidence = reusable_proof(source, sid, org, url)
            if evidence:
                result = dict(result, **evidence, status="located")
        prior_raw = json.loads(row[5] or "{}")
        previous = stored(prior_raw)
        historical = prior_raw.get("applicationResolution", {})
        if (
            not previous
            and isinstance(historical, dict)
            and historical.get("version") == 1
            and historical.get("status") == "closed"
        ):
            previous = historical
        if previous and previous.get("status") == "closed" and result["status"] in {"located", "blocked", "error"}:
            result = dict(previous, version=VERSION, checkedAt=clock(), accessStatus=result["status"])
        attempts = (previous or {}).get("attempts", 0) + 1
        result["attempts"] = attempts
        delay = (
            (60 if attempts == 1 else 300 if attempts == 2 else 3600)
            if result["status"] in {"review", "blocked", "error", "located"}
            else 86400
        )
        result["nextCheckAt"] = clock() + delay
        # 다른 작업자의 보완 값을 지우지 않도록 조회 후 최신 행을 다시 읽는다.
        con.execute("BEGIN IMMEDIATE")
        latest = con.execute("SELECT raw FROM postings WHERE id=?", (rid,)).fetchone()
        try:
            data = json.loads(latest[0] or "{}")
        except ValueError:
            data = {}
        if not isinstance(data, dict):
            data = {}
        data["applicationResolution"] = result
        con.execute("UPDATE postings SET raw=? WHERE id=?", (json.dumps(data, ensure_ascii=False), rid))
        con.commit()
        stats["checked"] += 1
        stats["resolved"] += result["status"] in {"resolved", "platform", "located", "closed"}
        stats["deferred"] += result["status"] not in {"resolved", "platform", "located", "closed"}
    if stats["checked"]:
        revision(con).touch()
    return stats


def revision(con):
    path = Path(con.execute("PRAGMA database_list").fetchone()[2]).parent / ".application-links-revision"
    return path


class ResolverWorker:
    def __init__(self, connect=db.connect, interval=60):
        self.connect = connect
        self.interval = interval
        self.stop = threading.Event()
        self.wake = threading.Event()
        self.ids = set()
        self.lock = threading.Lock()
        self.thread = threading.Thread(target=self._work, name="application-destination", daemon=True)
        self.thread.start()

    def request(self, ids):
        with self.lock:
            self.ids.update(list(ids)[:24])
            if len(self.ids) > 512:
                self.ids = set(list(self.ids)[:512])
        self.wake.set()

    def _work(self):
        while not self.stop.is_set():
            with self.lock:
                ids, self.ids = self.ids, set()
            try:
                with closing(self.connect()) as con:
                    collect(con, ids=ids or None)
            except Exception as exc:  # noqa: BLE001 - 다음 주기에 회복하는 작업자 경계.
                print("[application-destination]", type(exc).__name__, flush=True)
            self.wake.wait(self.interval)
            self.wake.clear()

    def close(self):
        self.stop.set()
        self.wake.set()
        self.thread.join(timeout=1)
