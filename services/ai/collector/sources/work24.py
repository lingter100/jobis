"""고용24 웹 채용정보 (정부 허브).

사람인·잡코리아·원티드·캐치·인크루트 등 23개 정보제공처가 연계한 공고를 함께 보여준다.
공식 API(채용정보)는 '워크넷 인증' 공고만 주는 것으로 보여, 연계 공고는 웹 화면에서 받는다.
IT 직무를 넓게 잡기 위해 여러 검색어를 돌리고, 등록일이 기준보다 오래되면 멈춘다.
이어서 기업형태(대기업·중견·공공·외국계)별로 검색어 없이 한 번 더 돌린다. 고용24가 매긴 기업형태를 raw.enterprise에
남겨 달력의 기업 분류로 쓰고, IT가 아닌 대기업·공기업 공고(자소설닷컴이 주로 다루는 공채)도 함께 받는다.
"""
import html
import json
import re
import time
from datetime import date, timedelta

from playwright.sync_api import sync_playwright

from .. import browser_network, db, net

URL = "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do"
KEYWORDS = ["개발", "프로그래머", "소프트웨어", "백엔드", "프론트엔드", "풀스택", "데이터", "인공지능", "AI",
            "머신러닝", "전산", "정보보안", "클라우드", "DevOps", "인프라", "네트워크", "IT", "ICT", "DX", "AX",
            "SW", "웹", "게임", "QA", "UX", "UI", "Data", "Developer", "Software", "Backend", "Frontend", "Cloud"]

# 영문 검색어는 단어로만 ("IT"가 UNIT·DIGITAL, "UI"가 BUILDING 안에서 걸리지 않게)
_KEYWORD_IN_TITLE = re.compile("|".join(
    rf"(?<![A-Za-z]){re.escape(k)}(?![A-Za-z])" if k.isascii() else re.escape(k) for k in KEYWORDS), re.IGNORECASE)


def title_matches(title):
    """검색어로 받은 공고가 지금 규칙(제목에서만 찾기)에도 걸리는지. 예전 '전체' 검색으로 들어온 공고를 거르는 데 쓴다."""
    return bool(_KEYWORD_IN_TITLE.search(title or ""))


# 고용24 검색 화면의 기업형태 체크박스 (enterPriseGbnParam)
ENTERPRISE = {"01": "대기업", "20": "중견기업", "04": "공기업", "05": "외국계기업"}
# 기업형태 검색에 함께 거는 학력 (b_academicGbn). 자소설닷컴처럼 대졸 공채 중심으로 받는다:
# 04 대졸(2~3년), 05 대졸(4년), 06 석사. 공기업은 블라인드 채용이 많아 00 학력무관도 받는다.
# 걸지 않으면 시설관리·단순직 공고가 수천 건 섞인다 (2026-10-21 중견기업 14일치 2,863건)
ACADEMIC = {"01": "04,05,06", "20": "04,05,06", "05": "04,05,06", "04": "00,04,05,06"}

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


def _search(pg, kw, page, enterprise=None):
    if page == 1:
        pg.goto(URL, wait_until="networkidle", timeout=90000)
        # 이 사이트는 Map을 덮어써서 evaluate 인자로 배열을 넘기면 깨진다. 값을 식 안에 넣는다
        js = """(()=>{document.querySelectorAll('input[name=empTpGbcdParam]').forEach(e=>e.checked=false);
          document.querySelectorAll('input[name=b_siteClcd]').forEach(e=>e.checked=(e.value==='all'));
          document.querySelectorAll('input[name=enterPriseGbnParam]').forEach(e=>e.checked=(e.value===%s));
          var acad=%s.split(',');
          document.querySelectorAll('input[name=b_academicGbn]').forEach(e=>e.checked=(acad.indexOf(e.value)>=0));
          document.getElementById('b_academicGbnoEdu').checked=(acad[0]==='');
          document.getElementById('srcKeyword').value=%s;
          if (%s) {  // 검색어는 제목에서만 찾는다 (전체로 찾으면 회사명·역세권명·직무내용의 '개발'·'AI'로 조리사·관리소장이 섞인다)
            document.getElementById('srckeywordAllChk').checked=false;
            document.getElementById('srckeywordWantedTitle').checked=true;
            document.getElementById('keywordWantedTitle').value='Y';
            ['keywordBusiNm','keywordJobCont','keywordStaAreaNm'].forEach(id=>document.getElementById(id).value='N');
          }
          document.getElementById('resultCnt').value='50';
          return 1;})()""" % (json.dumps(enterprise or ""), json.dumps(ACADEMIC.get(enterprise, "")), json.dumps(kw),
                              "true" if kw else "false")
        pg.evaluate(js)
    with pg.expect_navigation(wait_until="networkidle", timeout=90000):
        pg.evaluate("fn_Search(%s)" % json.dumps(str(page)))
    return pg.content()


def _mark_enterprise(con, rows, name):
    """이미 있던 공고에도 기업형태를 남긴다 (upsert는 처음 넣을 때만 raw를 쓴다)."""
    con.executemany("UPDATE postings SET raw = json_set(COALESCE(raw, '{}'), '$.enterprise', ?) "
                    "WHERE source = 'work24' AND source_id = ?", [(name, r["id"]) for r in rows])


def run(con, days=None, max_pages=300, keywords=KEYWORDS, enterprises=ENTERPRISE):
    days = days or db.lookback_days(con, "work24", initial=14)
    if not net.allowed(URL):
        raise net.Disallowed(URL)
    started = db.now()
    cutoff = (date.today() - timedelta(days=days)).isoformat()
    fetched = new = errors = 0
    per_kw = {}
    with sync_playwright() as p:
        b = browser_network.launch(p.chromium)
        pg = b.new_page()
        searches = [(kw, None) for kw in keywords] + [("", code) for code in enterprises]
        for kw, code in searches:
            label = f"기업형태:{enterprises[code]}" if code else kw
            kn = 0
            prev_first = None
            for page in range(1, max_pages + 1):
                try:
                    h = _search(pg, kw, page, code)
                except Exception:
                    errors += 1
                    break
                rows = [r for r in (_parse(x) for x in ROW.findall(h)) if r]
                if not rows or rows[0]["id"] == prev_first:
                    break
                prev_first = rows[0]["id"]
                for r in rows:
                    if code:
                        r["enterprise"] = enterprises[code]
                    n = db.upsert(con, "work24", r["id"], r["title"], r["org"], r["url"],
                                  posted=r["reg"], due=r["due"], provider=r["provider"], raw=r)
                    new += n
                    kn += n
                if code:
                    _mark_enterprise(con, rows, enterprises[code])
                con.commit()
                fetched += len(rows)
                regs = [r["reg"] for r in rows if r["reg"]]
                if regs and min(regs) < cutoff:
                    break
                time.sleep(1.0)
            per_kw[label] = kn
            con.commit()
        b.close()
    db.log_run(con, "work24", started, fetched, new, errors, note=json.dumps({"days": days, **per_kw}, ensure_ascii=False))
    return {"work24": (fetched, new)}
