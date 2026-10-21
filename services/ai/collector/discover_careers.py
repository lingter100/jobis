"""감시 목록 확장: 회사 홈페이지에서 채용 페이지·채용 플랫폼 찾기.  python -m collector.discover_careers [최대개수]

- 대상: companies 표(고용24 공채기업정보 등)의 홈페이지.
- 홈페이지 + '채용/인재채용/recruit/career/jobs' 링크 1단계까지 본다. robots.txt 확인, 호스트당 1초.
- 찾은 플랫폼 주소: 그리팅·recruiter.co.kr은 watch_targets에 바로 추가(발견 출처 'homepage'),
  그 밖의 플랫폼·자체 채용 페이지는 companies.career_url과 career_discovery 표에 기록 → 다음 수집기 우선순위.
"""
import json
import re
import sys
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urljoin, urlparse

from . import db, net

PLATFORMS = [
    ("greeting", re.compile(r"https?://([a-z0-9-]+)\.career\.greetinghr\.com", re.I)),
    ("recruiter", re.compile(r"https?://([a-z0-9-]+)\.recruiter\.co\.kr", re.I)),
    ("ninehire", re.compile(r"https?://([a-z0-9-]+\.ninehire\.site)", re.I)),
    ("incruit", re.compile(r"https?://([a-z0-9-]+\.incruit\.com)", re.I)),
    ("applyin", re.compile(r"https?://([a-z0-9-]+\.applyin\.co\.kr)", re.I)),
    ("careerlink", re.compile(r"https?://([a-z0-9-]+\.careerlink\.kr)", re.I)),
    ("jobda", re.compile(r"https?://([a-z0-9-]+\.jobda\.im)", re.I)),
    ("saramin_hire", re.compile(r"https?://([a-z0-9-]+\.saramin\.co\.kr)", re.I)),
    ("wanted", re.compile(r"https?://(?:www\.)?wanted\.co\.kr/company/(\d+)", re.I)),
    ("remember", re.compile(r"https?://career\.rememberapp\.co\.kr/job/company/(\d+)", re.I)),
]
CAREER_LINK = re.compile(r'<a[^>]+href="([^"#]+)"[^>]*>(.*?)</a>', re.I | re.S)
CAREER_WORD = re.compile(r"채용|인재\s*채용|인재영입|recruit|career|jobs?\b|join\s*us", re.I)

DDL = """CREATE TABLE IF NOT EXISTS career_discovery (
  company_id INTEGER PRIMARY KEY, homepage TEXT, checked TEXT, status TEXT,
  career_pages TEXT, platforms TEXT)"""


def _fetch(url):
    if not net.allowed(url):
        return None, "robots"
    try:
        r = net.get(url)
    except net.Disallowed:
        return None, "robots"
    except Exception as e:
        return None, f"error:{type(e).__name__}"
    if r.status_code >= 400:
        return None, f"http{r.status_code}"
    return r, "ok"


def _scan(html, base):
    found = []
    for plat, rx in PLATFORMS:
        for m in rx.finditer(html):
            found.append((plat, m.group(1).lower()))
    links = []
    for href, text in CAREER_LINK.findall(html):
        t = re.sub(r"<[^>]+>", " ", text)
        if CAREER_WORD.search(t) or CAREER_WORD.search(href):
            u = urljoin(base, href.strip())
            if u.startswith("http"):
                links.append(u)
    return found, list(dict.fromkeys(links))[:5]


def check_company(cid, homepage):
    hp = homepage.strip()
    if not hp.startswith("http"):
        hp = "http://" + hp
    r, st = _fetch(hp)
    if r is None:
        return cid, hp, st, [], []
    found, links = _scan(r.text, str(r.url))
    pages = []
    for u in links[:3]:  # 채용 링크 한 단계
        if any(rx.search(u) for _, rx in PLATFORMS):
            found += [(p, m.group(1).lower()) for p, rx in PLATFORMS for m in [rx.search(u)] if m]
            pages.append(u)
            continue
        r2, st2 = _fetch(u)
        if r2 is None:
            continue
        pages.append(str(r2.url))
        f2, _ = _scan(r2.text, str(r2.url))
        found += f2
        f3 = [(p, m.group(1).lower()) for p, rx in PLATFORMS for m in [rx.search(str(r2.url))] if m]
        found += f3
    return cid, hp, "ok", pages, sorted(set(found))


def run(con, limit=None, workers=24):
    con.execute(DDL)
    done = {r[0] for r in con.execute("SELECT company_id FROM career_discovery")}
    rows = [(cid, hp) for cid, hp in con.execute("SELECT id, homepage FROM companies WHERE homepage IS NOT NULL AND homepage != ''")
            if cid not in done]
    if limit:
        rows = rows[:limit]
    t0 = time.time()
    added, stats, plats = 0, Counter(), Counter()
    with ThreadPoolExecutor(workers) as ex:
        futs = [ex.submit(check_company, cid, hp) for cid, hp in rows]
        for i, f in enumerate(as_completed(futs), 1):
            try:
                cid, hp, st, pages, found = f.result()
            except Exception as e:
                continue
            stats[st if not st.startswith("error") else "error"] += 1
            con.execute("INSERT OR REPLACE INTO career_discovery VALUES(?,?,?,?,?,?)",
                        (cid, hp, db.now(), st, json.dumps(pages, ensure_ascii=False), json.dumps(found)))
            for plat, ident in found:
                plats[plat] += 1
                if plat in ("greeting", "recruiter"):
                    host = f"{ident}.career.greetinghr.com" if plat == "greeting" else f"{ident}.recruiter.co.kr"
                    if ident not in ("www", "career", "api-recruiter", "infra1-static") and not con.execute(
                            "SELECT 1 FROM watch_targets WHERE platform=? AND host=?", (plat, host)).fetchone():
                        con.execute("INSERT INTO watch_targets(platform,host,discovered_from,first_seen) VALUES(?,?,?,?)",
                                    (plat, host, "homepage", db.now()))
                        added += 1
            if pages:
                con.execute("UPDATE companies SET career_url=? WHERE id=?", (pages[0], cid))
            con.commit()  # 네트워크 대기 중 쓰기 잠금을 들고 있지 않도록 결과마다 즉시 커밋
            if i % 200 == 0:
                print(f"  {i}/{len(rows)} checked, +{added} watch targets, {time.time()-t0:.0f}s", flush=True)
    con.commit()
    res = {"checked": len(rows), "status": dict(stats), "platform_mentions": dict(plats.most_common()),
           "new_watch_targets": added, "seconds": round(time.time() - t0)}
    db.log_run(con, "discover_careers", db.now(), len(rows), added, stats.get("error", 0), note=json.dumps(res, ensure_ascii=False)[:500])
    return res


if __name__ == "__main__":
    con = db.connect()
    lim = int(sys.argv[1]) if len(sys.argv) > 1 else None
    print(json.dumps(run(con, lim), ensure_ascii=False, indent=1))
