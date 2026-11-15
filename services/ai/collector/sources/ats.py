"""채용 플랫폼(ATS) 원본 감시 + 발견 루프.

- 발견: 이미 모은 공고의 원본 주소(잡알리오 srcUrl, 공채속보 원본 주소)에서 플랫폼별 회사 호스트를 찾아 감시 목록에 등록한다.
- recruiter.co.kr(마이다스인): 회사 페이지는 robots 허용, 목록 API 호스트(api-recruiter)는 robots 전체 차단.
  → API를 직접 부르지 않고, 허용된 회사 페이지를 브라우저로 열어 페이지가 스스로 받아오는 목록 응답만 읽는다. 페이지 넘김은 화면 버튼으로.
- 그리팅: 회사 채용 홈 HTML의 __NEXT_DATA__에 진행 중 공고 전체가 들어 있다(사이트맵 건수와 일치 확인).
"""
import json
import re
from collections import Counter

from .. import browser_network, db, net

PLATFORMS = {"recruiter": re.compile(r"^[a-z0-9-]+\.recruiter\.co\.kr$"),
             "greeting": re.compile(r"^[a-z0-9-]+\.career\.greetinghr\.com$")}
# 공고 원문·원본 데이터 안에 적힌 회사 채용 사이트 주소 (예: "지원: https://gsretail.recruiter.co.kr")
HOST_IN_TEXT = re.compile(r"\b([a-z0-9-]+\.recruiter\.co\.kr|[a-z0-9-]+\.career\.greetinghr\.com)\b", re.IGNORECASE)
# 플랫폼 공용 호스트(회사 사이트가 아님)
NOT_COMPANY = {"www.recruiter.co.kr", "api-recruiter.recruiter.co.kr", "app.recruiter.co.kr"}
# 원문에 주소가 없지만 채용 사이트가 이 플랫폼인 회사 (회사 채용 홈이 이 주소로 넘어감을 확인)
KNOWN_HOSTS = [("recruiter", "koreanair.recruiter.co.kr")]


def _hosts_in_collected(con):
    """이미 모은 공고 원문과 원본 데이터에 적힌 회사 채용 사이트 → 그 주소를 적은 공고들의 회사명 목록."""
    hosts = {}
    for text, org in con.execute(
            "SELECT d.html, p.org FROM posting_details d JOIN postings p ON p.id = d.posting_id "
            "WHERE p.source NOT IN ('recruiter', 'greeting') AND (d.html LIKE '%recruiter.co.kr%' OR d.html LIKE '%greetinghr.com%') "
            "UNION ALL SELECT raw, org FROM postings WHERE source NOT IN ('recruiter', 'greeting') "
            "AND (raw LIKE '%recruiter.co.kr%' OR raw LIKE '%greetinghr.com%')"):
        for h in HOST_IN_TEXT.findall(text or ""):
            hosts.setdefault(h.lower(), []).append(org)
    return {h: orgs for h, orgs in hosts.items() if h not in NOT_COMPANY}


def _company_name(orgs):
    """주소를 적은 공고들의 회사명 중 가장 많은 것. 하나의 공고에만 적혔으면 그 회사명은 믿지 않는다(채용대행 등)."""
    names = Counter(re.sub(r"\s+", " ", re.sub(r"\(주\)|㈜|주식회사", "", o or "")).strip() for o in orgs)
    names.pop("", None)
    if not names:
        return None
    name, count = names.most_common(1)[0]
    return name if count >= 2 or len(names) == 1 else None


def _ensure_company_column(con):
    if "company" not in {r[1] for r in con.execute("PRAGMA table_info(watch_targets)")}:
        con.execute("ALTER TABLE watch_targets ADD COLUMN company TEXT")


BRACKET_COMPANY = re.compile(r"^\s*\[([^\]]{2,30})\]")


def org_for(title, host, company=None):
    """recruiter 공고 회사명: 제목의 [회사] 머리말 > 그 주소를 적은 공고들의 회사명 > 호스트 이름."""
    m = BRACKET_COMPANY.match(title or "")
    if m and not re.search(r"채용|모집|경력|신입|인턴|공고|마감|상시", m.group(1)):
        return m.group(1).strip()
    return company or host.split(".")[0]


def _rename_recruiter_orgs(con):
    """예전에 호스트 이름(hd, k-water …)을 회사명으로 넣은 recruiter 공고를 고친다 (upsert는 회사명을 바꾸지 않는다)."""
    company = dict(con.execute("SELECT host, company FROM watch_targets WHERE platform = 'recruiter'").fetchall())
    rows = con.execute("SELECT id, title, org, provider FROM postings WHERE source = 'recruiter'").fetchall()
    for row_id, title, org, host in rows:
        if host and org == host.split(".")[0]:
            better = org_for(title, host, company.get(host))
            if better != org:
                con.execute("UPDATE postings SET org = ? WHERE id = ?", (better, row_id))


def discover(con):
    urls = []
    for src, url, raw in con.execute("SELECT source, url, raw FROM postings WHERE source IN ('alio_api','alio_gap','work24_gongchae')"):
        if src == "work24_gongchae":
            urls.append((src, url))
        else:
            try:
                urls.append((src, json.loads(raw).get("srcUrl")))
            except Exception:
                pass
    candidates = []
    for src, u in urls:
        m = re.match(r"https?://([^/\s?#]+)", (u or "").strip())
        if m:
            candidates.append((src, m.group(1).lower()))
    in_text = _hosts_in_collected(con)
    candidates += [("collected_text", h) for h in sorted(in_text)]
    candidates += [("known", h) for _, h in KNOWN_HOSTS]
    _ensure_company_column(con)
    added = 0
    for src, host in candidates:
        for plat, pat in PLATFORMS.items():
            if pat.match(host) and not con.execute("SELECT 1 FROM watch_targets WHERE platform=? AND host=?", (plat, host)).fetchone():
                con.execute("INSERT INTO watch_targets(platform,host,discovered_from,first_seen) VALUES(?,?,?,?)",
                            (plat, host, src, db.now()))
                added += 1
    for host, orgs in in_text.items():
        if name := _company_name(orgs):
            con.execute("UPDATE watch_targets SET company = ? WHERE host = ?", (name, host))
    _rename_recruiter_orgs(con)
    con.commit()
    return added


def _greeting(con, host):
    url = f"https://{host}/"
    if not net.allowed(url):
        raise net.Disallowed(url)
    t = net.get(url).text
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', t, re.S)
    if not m:
        return 0, 0
    found = {}

    def walk(o):
        if isinstance(o, dict):
            if "openingId" in o and "title" in o:
                found[o["openingId"]] = o
                return
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(json.loads(m.group(1)))
    new = 0
    for oid, o in found.items():
        org = (o.get("group") or {}).get("name")
        new += db.upsert(con, "greeting", f"{host}:{oid}", o.get("title"), org, f"https://{host}/o/{oid}",
                         posted=(o.get("openDate") or "")[:10], due=(o.get("dueDate") or None), provider=host,
                         raw={k: o.get(k) for k in ("openingId", "title", "openDate", "dueDate", "workspaceDivision")})
    return len(found), new


NEXT_SELECTORS = ["[class*='next' i]:not([class*='disabled' i])", "button[aria-label*='다음']", "a[aria-label*='다음']",
                  "button[aria-label*='next' i]", "text='>'", "text='›'"]


def _click_page(page, n):
    """페이지 번호 n을 누른다. 번호가 안 보이면(1~5 묶음 등) '다음' 화살표로 다음 묶음을 연 뒤 다시 찾는다.
    텍스트 찾기를 먼저 짧게 시도한다 (버튼 역할 찾기를 먼저 하면 실패 시 8초씩 버림)."""
    for _ in range(3):
        for loc in (page.locator(f"text='{n}'"), page.get_by_role("button", name=str(n), exact=True)):
            try:
                loc.last.click(timeout=1500)
                return True
            except Exception:
                continue
        moved = False
        for sel in NEXT_SELECTORS:
            try:
                page.locator(sel).last.click(timeout=1500)
                page.wait_for_timeout(1200)
                moved = True
                break
            except Exception:
                continue
        if not moved:
            return False
    return False


def _recruiter(con, page, host):
    url = f"https://{host}/career/home"
    if not net.allowed(url):
        raise net.Disallowed(url)
    seen, meta = {}, {}
    resp_count = [0]
    pages_got = set()

    def onresp(r):
        # 정렬 방식과 관계없이, 필터가 비어 있는(=전체) 목록 응답은 모두 읽는다.
        if "position/v1/jobflex" in r.url and r.request.method == "POST":
            try:
                req = json.loads(r.request.post_data or "{}")
                f = req.get("filter") or {}
                if (f.get("keyword") or "") == "" and not any(v for k, v in f.items() if isinstance(v, list)):
                    d = r.json()
                    meta.update(d.get("pagination") or {})
                    for x in d.get("list") or []:
                        seen[x["positionSn"]] = x
                    resp_count[0] += 1
                    pages_got.add((d.get("pagination") or {}).get("page"))
            except Exception:
                pass
    page.on("response", onresp)
    try:
        net.throttle(url)
        # networkidle은 분석 스크립트가 계속 도는 사이트에서 최대 대기시간을 다 쓴다 → 문서만 뜨면 목록 응답을 기다린다
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        if not net.allowed(page.url):
            raise net.Disallowed(f"redirected to disallowed {page.url}")
        for _ in range(30):  # 목록 응답을 최대 15초 기다린다
            if meta:
                break
            page.wait_for_timeout(500)
        if not meta:
            # 홈에 목록이 없는 회사: 메뉴 링크와 흔한 목록 주소를 차례로 열어본다.
            links = re.findall(r'href="(/career/[^"#?]*(?:job|recruit|position|notice)[^"#?]*)"', page.content())
            cands = list(dict.fromkeys(links + ["/career/jobs", "/career/job", "/career/jobs2", "/career/recruit"]))
            for path in cands:
                u2 = f"https://{host}{path}"
                if not net.allowed(u2):
                    continue
                net.throttle(u2)
                try:
                    page.goto(u2, wait_until="domcontentloaded", timeout=60000)
                except Exception:
                    continue
                for _ in range(20):
                    if meta:
                        break
                    page.wait_for_timeout(500)
                if meta:
                    break
        if not meta:
            raise RuntimeError("no list response (0건으로 처리하지 않음)")
        total = meta.get("totalCount") or 0
        pages = meta.get("totalPages") or 1
        for n in range(2, pages + 1):
            if len(seen) >= total:
                break
            ok = False
            for attempt in range(2):
                if not _click_page(page, n):
                    break
                # 요청한 페이지 번호의 응답이 실제로 올 때까지 기다린다 (늦게 온 첫 화면 응답을 착각하지 않도록)
                for _ in range(60):
                    if n in pages_got:
                        ok = True
                        break
                    page.wait_for_timeout(250)
                if ok:
                    break
            if not ok:
                raise RuntimeError(f"page {n} response not received ({len(seen)}/{total})")
    finally:
        page.remove_listener("response", onresp)
    new = 0
    company = (con.execute("SELECT company FROM watch_targets WHERE host = ?", (host,)).fetchone() or [None])[0]
    for sn, x in seen.items():
        new += db.upsert(con, "recruiter", f"{host}:{sn}", x.get("title"), org_for(x.get("title"), host, company),
                         f"https://{host}/career/jobs/{sn}",
                         posted=(x.get("startDateTime") or "")[:10], due=(x.get("endDateTime") or "")[:10] or None,
                         provider=host, raw=x)
    if len(seen) < (meta.get("totalCount") or 0):
        raise RuntimeError(f"incomplete {len(seen)}/{meta['totalCount']}")
    return len(seen), new


def _check_one(con, b, plat, host):
    try:
        pg = b.new_page()  # 브라우저가 죽어 있으면 여기서 실패한다 → 오류로 기록하고 다음으로
    except Exception as e:
        con.execute("UPDATE watch_targets SET last_checked=?, last_error=? WHERE platform=? AND host=?",
                    (db.now(), f"browser: {str(e)[:150]}", plat, host))
        raise BrowserDead(str(e))
    try:
        f, n = _greeting(con, host) if plat == "greeting" else _recruiter(con, pg, host)
        con.execute("UPDATE watch_targets SET last_checked=?, last_count=?, last_error=NULL WHERE platform=? AND host=?",
                    (db.now(), f, plat, host))
        return f, n, 0
    except Exception as e:
        con.execute("UPDATE watch_targets SET last_checked=?, last_error=? WHERE platform=? AND host=?",
                    (db.now(), (f"robots 차단: {e}" if isinstance(e, net.Disallowed) else str(e))[:200], plat, host))
        if "Target page, context or browser has been closed" in str(e) or "Connection closed" in str(e):
            raise BrowserDead(str(e))
        return 0, 0, 1
    finally:
        try:
            pg.close()
        except Exception:
            pass


class BrowserDead(Exception):
    pass


def _worker(chunk, deadline=None):
    """프로세스마다 자기 DB 연결과 브라우저를 쓴다. 브라우저가 죽으면 다시 띄워 이어간다."""
    import time

    from playwright.sync_api import sync_playwright
    con = db.connect()
    tot = [0, 0, 0]
    with sync_playwright() as p:
        b = browser_network.launch(p.chromium)
        for plat, host in chunk:
            if deadline and time.time() > deadline:
                break  # 남은 회사는 다음 실행이 처리 (확인 시각이 오래된 순)
            for attempt in range(2):
                try:
                    r = _check_one(con, b, plat, host)
                    tot = [a + c for a, c in zip(tot, r)]
                    break
                except BrowserDead:
                    try:
                        b.close()
                    except Exception:
                        pass
                    b = browser_network.launch(p.chromium)
                    if attempt == 1:
                        tot[2] += 1
            con.commit()
        try:
            b.close()
        except Exception:
            pass
    con.close()
    return tot


def run(con, workers=4, budget_sec=45 * 60):
    """병렬 감시. 작업 프로세스가 죽거나 시간을 넘겨도 전체가 멈추지 않는다.
    - multiprocessing.Pool은 작업 프로세스가 갑자기 죽으면 끝없이 기다린다 → ProcessPoolExecutor(고장 시 오류) + 시간 제한
    - 끝내지 못한 회사는 이번 실행에서 확인되지 않은 것으로 남고, 남은 시간 안에서 순차로 처리한다."""
    import time
    from concurrent.futures import ProcessPoolExecutor, wait
    started = db.now()
    t0 = time.time()
    deadline = t0 + budget_sec
    added = discover(con)
    # 오래 확인 안 된 회사부터 (중간에 끊겨도 다음 실행이 이어받도록)
    rows = con.execute("SELECT platform, host, COALESCE(last_count, 10) FROM watch_targets WHERE platform IN ('recruiter', 'greeting') "
                       "ORDER BY COALESCE(last_checked, '') ASC").fetchall()
    targets = [(p, h) for p, h, _ in rows]
    chunks, loads = [[] for _ in range(workers)], [0] * workers
    for p, h, w in sorted(rows, key=lambda r: -r[2]):
        i = loads.index(min(loads))
        chunks[i].append((p, h))
        loads[i] += w + 5
    fetched = new = errors = 0
    broken = None
    if workers > 1:
        ex = ProcessPoolExecutor(workers)
        futs = [ex.submit(_worker, c, deadline) for c in chunks if c]
        done, pending = wait(futs, timeout=max(60, deadline - time.time() + 120))
        for f in done:
            try:
                r = f.result()
                fetched, new, errors = fetched + r[0], new + r[1], errors + r[2]
            except Exception as e:  # BrokenProcessPool 등
                broken = f"{type(e).__name__}: {str(e)[:120]}"
        if pending:
            broken = (broken or "") + f" / {len(pending)}개 작업자 시간 초과"
            for proc in list(getattr(ex, "_processes", {}).values()):
                try:
                    proc.kill()
                except Exception:
                    pass
        ex.shutdown(wait=False, cancel_futures=True)
    # 이번 실행에서 확인하지 못한 회사(작업자 고장·시간 초과) + 일시적 실패를 남은 시간 안에 순차로
    left = [(p, h) for p, h in con.execute(
        "SELECT platform, host FROM watch_targets WHERE platform IN ('recruiter', 'greeting') AND (COALESCE(last_checked,'') < ? "
        "OR last_error LIKE '%Timeout%' OR last_error LIKE 'incomplete%' OR last_error LIKE 'page % response not received%' "
        "OR last_error LIKE 'browser:%') ORDER BY COALESCE(last_checked,'')", (started,))]
    if workers == 1:
        left = targets
    if left and time.time() < deadline + 15 * 60:
        f2, n2, e2 = _worker(left, deadline + 15 * 60)
        fetched, new = fetched + f2, new + n2
        errors += e2
    unchecked = con.execute("SELECT COUNT(*) FROM watch_targets WHERE platform IN ('recruiter', 'greeting') AND COALESCE(last_checked,'') < ?",
                            (started,)).fetchone()[0]
    dur = time.time() - t0
    note = f"targets {len(targets)}, newly discovered {added}, workers {workers}, retried {len(left)}, unchecked {unchecked}, {dur:.0f}s"
    if broken:
        note += f", 병렬 작업 이상: {broken}"
    db.log_run(con, "ats", started, fetched, new, errors, note=note)
    db.set_health(con, "ats", fetched, None, (f"이번 실행에서 확인 못 한 회사 {unchecked}곳" if unchecked else None), round(dur, 1))
    return {"ats(recruiter+greeting)": (fetched, new)}

