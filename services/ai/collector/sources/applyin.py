"""어플라이인(applyin.co.kr, 사람인 채용 솔루션) 채용 사이트 감시.

- 회사별 하위 도메인의 화면(앱)이 스스로 요청하는 같은 주소의 목록(GET /jobs, JSON)을 읽는다.
  robots.txt: 전체 허용(GPTBot만 금지). 처음에는 브라우저로 열 때 시간 초과가 나서 보류했지만,
  앱 코드에서 목록 요청 경로를 찾아 브라우저 없이 확인했다.
- 진행 중·마감 공고가 함께 오며, 마감일로 구분한다.
"""
import json
import time
from datetime import datetime, timedelta

from .. import db, net

HEADERS = {"Accept": "application/json", "X-Requested-With": "XMLHttpRequest"}


def seed(con):
    added = 0
    for (p,) in con.execute("SELECT platforms FROM career_discovery WHERE platforms LIKE '%applyin%'"):
        for plat, ident in json.loads(p or "[]"):
            if plat == "applyin" and not con.execute(
                    "SELECT 1 FROM watch_targets WHERE platform='applyin' AND host=?", (ident,)).fetchone():
                con.execute("INSERT INTO watch_targets(platform,host,discovered_from,first_seen) VALUES('applyin',?,?,?)",
                            (ident, "homepage", db.now()))
                added += 1
    con.commit()
    return added


def _kst_date(s):
    if not s:
        return None
    try:
        t = datetime.fromisoformat(s.replace("Z", "+00:00").split(".")[0] + ("+00:00" if "+" not in s else ""))
    except Exception:
        try:
            t = datetime.strptime(s[:19], "%Y-%m-%dT%H:%M:%S")
        except Exception:
            return None
    return (t + timedelta(hours=9)).strftime("%Y%m%d")


def _one(con, host):
    url = f"https://{host}/jobs"
    if not net.allowed(url):
        raise net.Disallowed(url)
    net.throttle(url)
    r = net._client.get(url, headers=HEADERS)
    if r.status_code == 404:
        return 0, 0  # 회사가 사이트를 닫음(준비 중)
    r.raise_for_status()
    if "json" not in r.headers.get("content-type", ""):
        raise RuntimeError(f"not json: {r.headers.get('content-type')}")
    d = r.json()
    if not isinstance(d.get("data"), list):
        raise RuntimeError("no list in response")
    org = (d.get("organization") or {}).get("ORG_NM")
    new = 0
    for j in d["data"]:
        jid = j.get("id")
        link = ((j.get("links") or {}).get("jobs.show") or f"https://{host}/jobs/{jid}").split("?")[0]
        raw = {"id": jid, "title": j.get("title"), "status": (j.get("status") or {}).get("text"),
               "jobRole": [c.get("text") for c in (j.get("categories") or [])], "start": j.get("start"), "end": j.get("end")}
        new += db.upsert(con, "applyin", f"{host}:{jid}", j.get("title"), org, link,
                         posted=_kst_date(j.get("start")), due=_kst_date(j.get("end") or j.get("close")), provider=host, raw=raw)
    con.commit()
    return len(d["data"]), new


def run(con):
    seed(con)
    hosts = [h for (h,) in con.execute("SELECT host FROM watch_targets WHERE platform='applyin' ORDER BY host")]
    t0 = time.time(); total = new_total = errors = 0
    for host in hosts:
        try:
            n, new = _one(con, host)
            total += n; new_total += new
            con.execute("UPDATE watch_targets SET last_checked=?, last_count=?, last_error=NULL WHERE platform='applyin' AND host=?",
                        (db.now(), n, host))
        except Exception as e:
            errors += 1
            msg = f"robots 차단: {e}" if isinstance(e, net.Disallowed) else f"{type(e).__name__}: {str(e)[:200]}"
            con.execute("UPDATE watch_targets SET last_checked=?, last_error=? WHERE platform='applyin' AND host=?", (db.now(), msg, host))
        con.commit()
    db.set_health(con, "applyin", total, None, (f"{errors}/{len(hosts)} 회사 실패" if errors else None), round(time.time() - t0, 1))
    db.log_run(con, "applyin", db.now(), total, new_total, errors)
    return {"applyin": (total, new_total)}
