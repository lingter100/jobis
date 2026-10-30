"""데모데이 스타트업 채용 (robots.txt·약관 확인: 공고 페이지 수집 허용).

공고 번호가 순서대로 매겨지므로, 마지막으로 본 번호 다음부터 상세 페이지를 순서대로 확인한다.
상세 페이지의 JSON-LD(JobPosting)에서 제목·회사·게시일·마감일을 읽는다.
처음 실행 때는 최신 번호에서 거꾸로 backfill 개수만큼 확인한다.
"""
import json
import re

from .. import db, net

BASE = "https://demoday.co.kr"


def _latest_id():
    ids = []
    for path in ["/recruits", "/recruits/category/developer"]:
        t = net.get(BASE + path).text
        ids += [int(x) for x in re.findall(r'/recruits/(\d+)', t)]
    return max(ids) if ids else None


def _fetch(con, rid):
    r = net.get(f"{BASE}/recruits/{rid}")
    if r.status_code != 200:
        return None
    for blk in re.findall(r'<script type="application/ld\+json">(.*?)</script>', r.text, re.S):
        try:
            d = json.loads(blk)
        except json.JSONDecodeError:
            continue
        for x in d if isinstance(d, list) else [d]:
            if isinstance(x, dict) and x.get("@type") == "JobPosting":
                org = (x.get("hiringOrganization") or {}).get("name")
                from ..posting_metadata import demoday_fields
                x = demoday_fields(r.text, org)
                return db.upsert(con, "demoday", rid, x.get("title"), org, f"{BASE}/recruits/{rid}",
                                 posted=(x.get("datePosted") or "")[:10], due=x.get("validThrough"), raw=x)
    return None


def run(con, backfill=150, max_forward=400, stop_after_misses=15):
    started = db.now()
    fetched = new = misses = 0
    last = db.get_state(con, "demoday_last_id")
    latest = _latest_id()
    if last is None:
        ids = range(latest, latest - backfill, -1)
        top = latest
    else:
        ids = range(int(last) + 1, int(last) + 1 + max_forward)
        top = int(last)
    for rid in ids:
        res = _fetch(con, rid)
        if res is None:
            misses += 1
            if last is not None and misses >= stop_after_misses and rid > (latest or 0):
                break
            continue
        misses = 0
        fetched += 1
        new += res
        top = max(top, rid)
    db.set_state(con, "demoday_last_id", top)
    con.commit()
    db.log_run(con, "demoday", started, fetched, new, 0, note=f"top id {top}")
    return {"demoday": (fetched, new)}


def backfill(con, days=14, max_requests=4000, stop_after_old=30):
    """이미 받은 가장 작은 번호보다 아래로 내려가며, 게시일이 기준보다 오래된 공고가 연속으로 나오면 멈춘다."""
    from datetime import date, timedelta
    started = db.now()
    cutoff = (date.today() - timedelta(days=days)).isoformat()
    lo = con.execute("SELECT MIN(CAST(source_id AS INT)) FROM postings WHERE source='demoday'").fetchone()[0]
    fetched = new = old_streak = 0
    for rid in range(lo - 1, max(lo - 1 - max_requests, 0), -1):
        res = _fetch(con, rid)
        if res is None:
            continue
        fetched += 1
        new += res
        posted = con.execute("SELECT posted_date FROM postings WHERE source='demoday' AND source_id=?", (str(rid),)).fetchone()[0]
        old_streak = old_streak + 1 if posted and posted < cutoff else 0
        if old_streak >= stop_after_old:
            break
        con.commit()  # 동시 실행 시 잠김을 줄이려고 매 건 커밋
    con.commit()
    db.log_run(con, "demoday_backfill", started, fetched, new, 0, note=f"down to id {rid}, cutoff {cutoff}")
    return {"demoday_backfill": (fetched, new)}
