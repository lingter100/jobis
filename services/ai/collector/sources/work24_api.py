"""고용24 공식 API (개인회원 범위).

개인회원은 채용정보 목록·상세(210L01)를 쓸 수 없고, 아래만 쓸 수 있다.
- 공채속보(210L21): 대기업·중견 공채. 공고마다 회사 원본 채용 페이지 주소(empWantedHomepgDetail)가 있다 → 발견 루프 재료.
- 공채기업정보(210L31): 공채하는 기업 목록과 홈페이지 → 감시 목록 출발점.
"""
import re
import xml.etree.ElementTree as ET

from .. import db, net
from ..config import require_key

BASE = "https://www.work24.go.kr/cm/openApi/call/wk/callOpenApiSvcInfo{}.do"


def _call(code, page, display=100):
    r = net.get(BASE.format(code), params=dict(authKey=require_key("WORK24_KEY_RECRUIT"), callTp="L", returnType="XML",
                                                startPage=page, display=display), check_robots=False)
    r.raise_for_status()
    return ET.fromstring(r.content)


def _txt(el, tag):
    v = el.findtext(tag)
    return v.strip() if v and v.strip() else None


def run_gongchae(con, max_pages=20):
    fetched = new = 0
    for page in range(1, max_pages + 1):
        root = _call("210L21", page)
        items = root.findall("dhsOpenEmpInfo")
        for it in items:
            d = {c.tag: (c.text or "").strip() for c in it}
            new += db.upsert(con, "work24_gongchae", d["empSeqno"], d.get("empWantedTitle"), d.get("empBusiNm"),
                             d.get("empWantedHomepgDetail") or None, posted=d.get("empWantedStdt"),
                             due=d.get("empWantedEndt"), provider=d.get("coClcdNm"), raw=d)
        fetched += len(items)
        if len(items) < 100:
            break
    con.commit()
    return fetched, new


def run_companies(con, max_pages=100):
    fetched = new = 0
    for page in range(1, max_pages + 1):
        root = _call("210L31", page)
        items = root.findall("dhsOpenEmpHireInfo")
        for it in items:
            d = {c.tag: (c.text or "").strip() for c in it}
            d.pop("coIntroCont", None)
            new += db.upsert_company(con, "work24_company", d.get("empCoNo"), d.get("coNm"), busino=d.get("busino"),
                                     size_class=d.get("coClcdNm") or None, homepage=d.get("homepg") or None, raw=d)
        fetched += len(items)
        if len(items) < 100:
            break
    con.commit()
    return fetched, new


def run(con):
    started = db.now()
    f1, n1 = run_gongchae(con)
    db.log_run(con, "work24_gongchae", started, f1, n1, 0)
    started = db.now()
    f2, n2 = run_companies(con)
    db.log_run(con, "work24_company", started, f2, n2, 0)
    return {"work24_gongchae": (f1, n1), "work24_company(회사)": (f2, n2)}
