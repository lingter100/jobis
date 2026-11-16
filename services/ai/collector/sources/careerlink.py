"""커리어링크(careerlink.kr, inHR) 채용 사이트 감시.

- 회사별 하위 도메인({sub}.careerlink.kr)의 /jobs 화면을 열고, 그 화면이 스스로 받는 목록 응답
  (POST api.inhr.co.kr/v1/recruit/jd/list, 그룹사는 /recruit/afco/jd/list)만 읽는다. 데이터 서버를 직접 호출하지 않는다.
- robots.txt: 회사 하위 도메인은 관리·로그인 경로만 금지, 데이터 서버는 robots.txt 없음(404 = 제한 없음).
- 화면에 표시되는 "총 N건"과 받은 공고 수를 비교해, 모자라면 오류로 남긴다(무음 누락 금지).
- 감시 대상은 watch_targets(platform='careerlink'). 회사 홈페이지 탐색(discover_careers)에서 발견된 하위 도메인을 넣는다.
"""
import json
import re
import time

from .. import browser_network, db, net
from ..config import USER_AGENT

SKIP = {"www", "univ", "n-hrlab", "cr"}  # 커리어링크 자체 소개·데모 도메인
TAG = re.compile(r"<[^>]+>")


def seed(con):
    """홈페이지 탐색 결과에서 커리어링크 하위 도메인을 감시 목록에 넣는다."""
    added = 0
    for (p,) in con.execute("SELECT platforms FROM career_discovery WHERE platforms LIKE '%careerlink%'"):
        for plat, ident in json.loads(p or "[]"):
            if plat != "careerlink":
                continue
            sub = ident.split(".")[0]
            if sub in SKIP:
                continue
            if not con.execute("SELECT 1 FROM watch_targets WHERE platform='careerlink' AND host=?", (ident,)).fetchone():
                con.execute("INSERT INTO watch_targets(platform,host,discovered_from,first_seen) VALUES('careerlink',?,?,?)",
                            (ident, "homepage", db.now()))
                added += 1
    con.commit()
    return added


def _one(con, page, host):
    try:
        return _open(con, page, host, f"https://{host}/jobs")
    except RuntimeError as e:
        if "no list response" not in str(e):
            raise
        return _open(con, page, host, f"https://{host}/")  # 첫 화면에 목록을 두는 회사


def _open(con, page, host, url):
    if not net.allowed(url):
        raise net.Disallowed(url)
    got = []

    def on(r):
        if "/recruit/" in r.url and r.url.split("?")[0].endswith("/jd/list") and r.request.method == "POST":
            try:
                d = r.json().get("data") or {}
                if "rcrtList" in d:
                    got.append(d["rcrtList"])
            except Exception:
                pass

    page.on("response", on)
    try:
        net.throttle(url)
        page.goto(url, wait_until="domcontentloaded", timeout=40000)
        if not net.allowed(page.url):
            raise net.Disallowed(f"redirected to {page.url}")
        t0 = time.time()
        while not got and time.time() - t0 < 20:
            page.wait_for_timeout(500)
        page.wait_for_timeout(800)
        body = page.inner_text("body")
    finally:
        page.remove_listener("response", on)
    if not got:
        if "채용공고가 없습니다" in body or "공고가 없습니다" in body:
            return 0, 0, 0
        raise RuntimeError("no list response")
    items = {r["rcrtNo"]: r for r in got[-1]}
    m = re.search(r"총\s*([\d,]+)\s*건", body)
    expected = int(m.group(1).replace(",", "")) if m else None
    if expected is not None and len(items) < expected:
        raise RuntimeError(f"incomplete {len(items)}/{expected}")
    new = 0
    for no, r in items.items():
        jobs = [j.get("jobNmPath") or j.get("jobNm") for j in (r.get("rcrtJobInfList") or [])]
        text = TAG.sub(" ", r.get("rcrtCntn") or "")
        text = re.sub(r"\s+", " ", text)[:6000]
        raw = {"rcrtNo": no, "title": r.get("rcrtNm"), "jobRole": jobs, "career": r.get("carrTypeGbcdNm"),
               "hireType": r.get("hireTypeGbcdNm"), "description": text, "start": r.get("rcrtAcptStrtDtm"), "end": r.get("rcrtAcptEndDtm")}
        due = (r.get("rcrtAcptEndDtm") or "")[:10].replace("-", "") or None
        new += db.upsert(con, "careerlink", f"{host}:{no}", r.get("rcrtNm"), r.get("coNm"), f"https://{host}/jobs/{no}",
                         posted=(r.get("rcrtAcptStrtDtm") or "")[:10], due=due, provider=host, raw=raw)
    con.commit()
    return len(items), new, expected


def run(con):
    from playwright.sync_api import sync_playwright
    seed(con)
    hosts = [h for (h,) in con.execute("SELECT host FROM watch_targets WHERE platform='careerlink' ORDER BY host")]
    t0 = time.time()
    total = new_total = errors = 0
    with sync_playwright() as p:
        b = browser_network.launch(p.chromium)
        ctx = b.new_context(user_agent=USER_AGENT)
        page = ctx.new_page()
        for host in hosts:
            try:
                n, new, exp = _one(con, page, host)
                total += n; new_total += new
                con.execute("UPDATE watch_targets SET last_checked=?, last_count=?, last_error=NULL WHERE platform='careerlink' AND host=?",
                            (db.now(), n, host))
            except Exception as e:
                errors += 1
                con.execute("UPDATE watch_targets SET last_checked=?, last_error=? WHERE platform='careerlink' AND host=?",
                            (db.now(), f"{type(e).__name__}: {str(e)[:200]}", host))
            con.commit()
        b.close()
    db.set_health(con, "careerlink", total, None, (f"{errors}/{len(hosts)} 회사 실패" if errors else None), round(time.time() - t0, 1))
    db.log_run(con, "careerlink", db.now(), total, new_total, errors)
    return {"careerlink": (total, new_total)}
