"""수집기 실행: python -m collector.run [출처 ...] [--skip-details]  (기본: DEFAULT 순서로 전부)

한 번 실행의 순서: 출처별 목록 수집 → 출처 간 중복 묶기 → 공고 원문 수집.
원문 수집은 마감 전 공고 중 아직 없거나 옛 규칙(details.CONTENT_VERSION)으로 받은 것만 받는다.
매일 자동 실행에는 잠금·보고서·정리·알림까지 하는 collector.daily를 쓴다.
"""
import sys
import time

from . import db, dedup, details, company_logos
from .config import MissingKey
from .diagnostics import error_summary
from .sources import alio, work24, work24_api, demoday, ats, groups, rallit, careerlink, applyin

SOURCES = {"alio": alio.run, "work24_api": work24_api.run, "work24": work24.run, "demoday": demoday.run,
           "rallit": rallit.run, "ats": ats.run, "groups": groups.run, "careerlink": careerlink.run,
           "applyin": applyin.run, "demoday_backfill": demoday.backfill}
# 공채속보·잡알리오 원본 주소에서 ATS 감시 대상을 찾으므로 ats는 앞의 출처 뒤에 돌린다.
DEFAULT = ["alio", "work24_api", "work24", "demoday", "rallit", "ats", "groups", "careerlink", "applyin"]
DETAIL_WORKERS = 4


def collect(con, names=None):
    """출처별 목록 수집. 출처 하나가 실패해도 나머지는 계속한다.
    반환: [{"source", "status": ok|skipped|failed, "result": {이름: [받은 수, 새 공고 수]}, "error", "sec"}]"""
    results = []
    for name in names or DEFAULT:
        print(f"[{name}] 시작", flush=True)
        t0 = time.time()
        item = {"source": name, "status": "ok", "result": {}, "error": None}
        try:
            res = SOURCES[name](con)
            item["result"] = {k: [f, n] for k, (f, n) in res.items()}
            for k, (f, n) in res.items():
                print(f"[{k}] 받은 {f}건, 새 공고 {n}건", flush=True)
        except MissingKey as e:
            error = error_summary(e)
            print(f"[{name}] 건너뜀: {error}", flush=True)
            db.log_run(con, name, db.now(), 0, 0, 1, note=error)
            item.update(status="skipped", error=error)
        except Exception as e:
            error = error_summary(e)
            print(f"[{name}] 실패: {error}", flush=True)
            db.log_run(con, name, db.now(), 0, 0, 1, note=error)
            item.update(status="failed", error=error)
        item["sec"] = round(time.time() - t0, 1)
        results.append(item)
    return results


def main(args):
    names = [a for a in args if not a.startswith("--")]
    con = db.connect()
    collect(con, names)
    try:
        from . import logo_queue
        print("신규 기업 로고:", logo_queue.process(con, collect=company_logos.run, budget=30), flush=True)
        print("기업 로고:", company_logos.run(con), flush=True)
    except Exception as e:
        print(f"[company_logos] 실패: {type(e).__name__}", flush=True)
    total = con.execute("SELECT source, COUNT(*) FROM postings GROUP BY source").fetchall()
    print("누적:", dict(total), flush=True)
    print("중복 묶기:", dedup.build(con), flush=True)
    if "--skip-details" not in args:
        try:
            details.run(con, workers=DETAIL_WORKERS, active_only=True)
        except Exception as e:  # 원문 수집이 실패해도 목록 수집 결과는 남긴다
            error = error_summary(e)
            print(f"[details] 실패: {error}", flush=True)
            db.log_run(con, "details", db.now(), 0, 0, 1, note=error)


if __name__ == "__main__":
    main(sys.argv[1:])
