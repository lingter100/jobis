"""랠릿 (IT 직무 특화 채용 플랫폼).

확인(2026-10-04): www.rallit.com robots.txt는 공고 페이지 허용, 목록 API 호스트(b2c-api.rallit.com)는 robots.txt 없음(제한 없음),
이용약관에 자동 수집 금지 조항 없음. 화면이 쓰는 목록 API를 그대로 페이지 단위로 받는다. 받은 수가 totalCount보다 적으면 오류.
"""
import time

from .. import db, net

API = "https://b2c-api.rallit.com/client/api/v1/position"


def run(con, page_size=50):
    started = db.now()
    t0 = time.time()
    fetched = new = 0
    total = None
    page = 1
    seen = set()
    while True:
        r = net.get(API, params={"pageNumber": page, "pageSize": page_size, "isPublic": "false"})
        r.raise_for_status()
        d = r.json()["data"]
        total = d["totalCount"]
        items = d["items"]
        for x in items:
            seen.add(x["id"])
            due = x.get("endedAt")
            new += db.upsert(con, "rallit", x["id"], x.get("title"), x.get("companyName"), x.get("url"),
                             posted=None if (x.get("startedAt") or "").startswith("1970") else x.get("startedAt"),
                             due=None if (due or "").startswith("9999") else due, raw=x)
        fetched += len(items)
        if page >= d["totalPage"] or not items:
            break
        page += 1
    con.commit()
    err = None if len(seen) >= total else f"incomplete {len(seen)}/{total}"
    db.set_health(con, "rallit", len(seen), total, err, time.time() - t0)
    db.log_run(con, "rallit", started, fetched, new, 0 if err is None else 1, note=f"total {total}")
    if err:
        raise RuntimeError(err)
    return {"rallit": (len(seen), new)}
