"""고용24 웹 채용정보 (정부 허브).

사람인·잡코리아·원티드·캐치·인크루트 등 23개 정보제공처가 연계한 공고를 함께 보여준다.
공식 API(채용정보)는 '워크넷 인증' 공고만 주는 것으로 보여, 연계 공고는 웹 화면에서 받는다.
IT 직무를 넓게 잡기 위해 여러 검색어를 돌리고, 등록일이 기준보다 오래되면 멈춘다.
"""
import html
import json
import re
import time
from datetime import date, timedelta

from playwright.sync_api import sync_playwright

from .. import db, net

URL = "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do"
KEYWORDS = ["개발", "프로그래머", "소프트웨어", "백엔드", "프론트엔드", "풀스택", "데이터", "인공지능", "AI",
            "머신러닝", "전산", "정보보안", "클라우드", "DevOps", "인프라", "네트워크", "IT", "ICT", "DX", "AX"]

ROW = re.compile(r'<tr id="list\d+".*?</tr>', re.S)


def _parse(block):
    m = re.search(r'value="([^"|]+)\|([^"|]*)\|([^"|]*)\|([^"]*)"', block)
    a = re.search(r'href="(/wk/a/b/1500/empDetailAuthView\.do\?[^"]+)"', block)
    prov = re.search(r'alt="정보제공처 ([^"]+)"', block)
    text = re.sub(r"<[^>]+>", " ", block)
    due = re.search(r"마감일\s*:\s*([\d-]+|채용시까지|상시)", text)
    reg = re.search(r"등록일\s*:\s*([\d-]+)", text)
    if not m:
        return None
    return dict(id=m.group(1), info=m.group(2), org=html.unescape(m.group(3)).strip(),
                title=html.unescape(m.group(4)).strip(),
                url="https://www.work24.go.kr" + html.unescape(a.group(1)) if a else None,
                provider=prov.group(1) if prov else None,
                due=due.group(1) if due else None, reg=reg.group(1) if reg else None)


def _search(pg, kw, page):
    if page == 1:
        pg.goto(URL, wait_until="networkidle", timeout=90000)
        js = """(()=>{document.querySelectorAll('input[name=empTpGbcdParam]').forEach(e=>e.checked=false);
          document.querySelectorAll('input[name=b_siteClcd]').forEach(e=>e.checked=(e.value==='all'));
          document.getElementById('srcKeyword').value=%s;
          document.getElementById('resultCnt').value='50';
          return 1;})()""" % json.dumps(kw)
        pg.evaluate(js)
    with pg.expect_navigation(wait_until="networkidle", timeout=90000):
        pg.evaluate("fn_Search(%s)" % json.dumps(str(page)))
    return pg.content()


def run(con, days=None, max_pages=300, keywords=KEYWORDS):
    days = days or db.lookback_days(con, "work24", initial=14)
    if not net.allowed(URL):
        raise net.Disallowed(URL)
    started = db.now()
    cutoff = (date.today() - timedelta(days=days)).isoformat()
    fetched = new = errors = 0
    per_kw = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        for kw in keywords:
            kn = 0
            prev_first = None
            for page in range(1, max_pages + 1):
                try:
                    h = _search(pg, kw, page)
                except Exception:
                    errors += 1
                    break
                rows = [r for r in (_parse(x) for x in ROW.findall(h)) if r]
                if not rows or rows[0]["id"] == prev_first:
                    break
                prev_first = rows[0]["id"]
                for r in rows:
                    n = db.upsert(con, "work24", r["id"], r["title"], r["org"], r["url"],
                                  posted=r["reg"], due=r["due"], provider=r["provider"], raw=r)
                    new += n
                    kn += n
                con.commit()
                fetched += len(rows)
                regs = [r["reg"] for r in rows if r["reg"]]
                if regs and min(regs) < cutoff:
                    break
                time.sleep(1.0)
            per_kw[kw] = kn
            con.commit()
        b.close()
    db.log_run(con, "work24", started, fetched, new, errors, note=json.dumps({"days": days, **per_kw}, ensure_ascii=False))
    return {"work24": (fetched, new)}
