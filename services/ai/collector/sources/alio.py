"""잡알리오(공공기관 채용정보).

세 방법을 함께 쓴다 (API 목록에서 진행여부 값이 빈 공고가 통째로 빠짐).
1. 공식 API 목록: 최신 번호부터 내려가며 마감일이 모두 지난 페이지가 나오면 멈추고,
   추가로 진행 중(ongoingYn=Y) 목록을 전부 받는다 (오래된 장기·상시 공고 누락 방지).
2. 번호 빈칸 확인: 목록에 없는 번호를 상세 API로 하나씩 조회한다.
3. 웹 목록: 진행 중 공고를 웹 화면에서 받아 교차 확인한다.
진행 여부는 API 값이 아니라 마감일로 직접 계산한다.
"""
import re
from datetime import date, timedelta

from .. import db, net
from ..config import MissingKey, require_key

API = "https://apis.data.go.kr/1051000/recruitment"
WEB = "https://job.alio.go.kr/recruit.do"


def _api(op, **q):
    q.update(serviceKey=require_key("DATA_GO_KR_KEY"), resultType="json")
    r = net.get(f"{API}/{op}", params=q, check_robots=False)
    r.raise_for_status()
    return r.json()


def _save_api(con, x, source="alio_api"):
    sn = x["recrutPblntSn"]
    return db.upsert(con, source, sn, x.get("recrutPbancTtl"), x.get("instNm"),
                     f"https://job.alio.go.kr/recruitview.do?idx={sn}",
                     posted=x.get("pbancBgngYmd"), due=x.get("pbancEndYmd"), raw=x)


def run_api(con, max_pages=60):
    today = date.today().strftime("%Y%m%d")
    fetched = new = 0
    seen = set()
    for page in range(1, max_pages + 1):
        res = _api("list", numOfRows=100, pageNo=page).get("result") or []
        for x in res:
            seen.add(x["recrutPblntSn"])
            new += _save_api(con, x)
        fetched += len(res)
        if not res or max(x["pbancEndYmd"] or "0" for x in res) < today:
            break
    # 오래 전에 올라왔지만 마감이 먼 상시·장기 공고는 위 스캔이 일찍 멈추면 빠진다 → 진행 중 목록을 따로 전부 받는다.
    for page in range(1, max_pages + 1):
        res = _api("list", numOfRows=100, pageNo=page, ongoingYn="Y").get("result") or []
        for x in res:
            new += _save_api(con, x)
        fetched += len(res)
        if len(res) < 100:
            break
    con.commit()
    return fetched, new, seen


def run_gaps(con, seen: set):
    """목록 범위 안에서 빠진 번호를 상세 조회로 확인한다."""
    if not seen:
        return 0, 0
    lo, hi = min(seen), max(seen)
    checked = set(int(v) for (v,) in con.execute(
        "SELECT source_id FROM postings WHERE source IN ('alio_api','alio_gap')"))
    import json as _json
    empty = set(_json.loads(db.get_state(con, "alio_gap_empty", "[]")))
    recent_floor = hi - 300  # 최근 300개 번호 안의 빈칸은 늦게 공개될 수 있어 매번 다시 확인
    gaps = [n for n in range(lo, hi) if n not in seen and n not in checked and (n >= recent_floor or n not in empty)]
    found = new = 0
    for n in gaps:
        r = _api("detail", sn=n)
        x = r.get("result")
        if isinstance(x, dict) and x.get("recrutPblntSn"):
            found += 1
            new += _save_api(con, x, source="alio_gap")
            empty.discard(n)
        else:
            empty.add(n)
    db.set_state(con, "alio_gap_empty", _json.dumps(sorted(empty)))
    con.commit()
    return len(gaps), new


ROW = re.compile(r'name="idxs" value="(\d+)".*?<a href="/recruitview.do\?idx=\d+"[^>]*>(.*?)</a>\s*</td>\s*<td>(.*?)</td>'
                 r'\s*<td>(.*?)</td>\s*<td>(.*?)</td>\s*<td>(.*?)</td>\s*<td>\s*(\S+?)</br>', re.S)


def run_web(con, days=60, max_pages=30):
    s = (date.today() - timedelta(days=days)).strftime("%Y.%m.%d")
    e = date.today().strftime("%Y.%m.%d")
    net.get(WEB)  # 세션 쿠키
    fetched = new = 0
    for p in range(1, max_pages + 1):
        t = net.post(WEB, data={"_csrf": "", "pageNo": p, "pageSet": 50, "s_date": s, "e_date": e,
                                "ing": "2", "order": "REG_DATE", "sort": "DESC"}).text
        rows = ROW.findall(t)
        for idx, title, org, loc, typ, reg, due in rows:
            title = re.sub(r"\s+", " ", title).strip()
            new += db.upsert(con, "alio_web", idx, title, org.strip(),
                             f"https://job.alio.go.kr/recruitview.do?idx={idx}",
                             posted=reg.strip(), due="20" + due.replace(".", "") if len(due) == 8 else due,
                             raw={"hireTypeNmLst": re.sub(r"<[^>]+>", " ", typ).strip()})
        fetched += len(rows)
        if len(rows) < 50:
            break
    con.commit()
    return fetched, new


def run(con):
    started = db.now()
    res = {}
    try:
        f1, n1, seen = run_api(con)
        db.log_run(con, "alio_api", started, f1, n1, 0)
        started = db.now()
        g, n2 = run_gaps(con, seen)
        db.log_run(con, "alio_gap", started, g, n2, 0, note=f"checked {g} gap serials")
        res.update(alio_api=(f1, n1), alio_gap=(g, n2))
    except MissingKey as e:
        # 키가 없어도 웹 목록은 받을 수 있다. 빠진 부분은 실패로 남긴다.
        print(f"[alio_api] 건너뜀: {e}", flush=True)
        db.log_run(con, "alio_api", started, 0, 0, 1, note=str(e))
    started = db.now()
    f3, n3 = run_web(con)
    db.log_run(con, "alio_web", started, f3, n3, 0)
    res["alio_web"] = (f3, n3)
    return res
