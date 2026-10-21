"""오래된 수집 데이터 정리.  python -m collector.cleanup [--days 90] [--prune-captures] [--dry-run]

매일 실행이 쌓이면 지난 공고의 원문과 캡처가 계속 늘어난다. 공고 목록(postings)은 출처 간 중복 묶기와
누락 점검에 쓰여 남기고, 화면에 다시 보일 일이 없는 원문·캡처만 지운다.

- 마감일이 retain_days일보다 지난 공고(마감일이 없으면 마지막으로 보인 날 기준)의 원문 HTML·캡처
- --prune-captures: 원문 HTML을 현재 규칙으로 받은 공고의 캡처 (웹은 원문이 있으면 캡처를 쓰지 않는다)
- 찍다가 남은 임시 파일(.tmp)
"""
import argparse
from datetime import date, timedelta

from . import details

RETAIN_DAYS = 90


def _remove_captures(con, ids, dry_run):
    removed = freed = 0
    for pid in ids:
        path = details.image_path(pid)
        if path.exists():
            freed += path.stat().st_size
            removed += 1
            if not dry_run:
                path.unlink()
    if not dry_run and ids:
        con.executemany("DELETE FROM posting_captures WHERE posting_id = ?", [(i,) for i in ids])
    return removed, freed


def prune(con=None, retain_days=RETAIN_DAYS, prune_captures=False, dry_run=False):
    con = con or details.connect()
    cut = date.today() - timedelta(days=retain_days)
    old = [pid for (pid,) in con.execute(
        "SELECT id FROM postings WHERE COALESCE(due_date, REPLACE(SUBSTR(last_seen, 1, 10), '-', '')) < ?",
        (cut.strftime("%Y%m%d"),))]
    out = {"cutoff": cut.isoformat(), "old_postings": len(old)}
    if old and not dry_run:
        con.executemany("DELETE FROM posting_details WHERE posting_id = ?", [(i,) for i in old])
    out["old_captures"], freed = _remove_captures(con, old, dry_run)
    if prune_captures:
        has_original = [pid for (pid,) in con.execute(
            "SELECT posting_id FROM posting_details WHERE status = 'ok' AND version >= ?", (details.CONTENT_VERSION,))]
        out["replaced_captures"], more = _remove_captures(con, has_original, dry_run)
        freed += more
    tmp = list(details.IMAGE_DIR.glob("*.tmp")) if details.IMAGE_DIR.exists() else []
    for p in tmp:
        freed += p.stat().st_size
        if not dry_run:
            p.unlink()
    out["tmp_files"] = len(tmp)
    out["freed_mb"] = round(freed / 1024 / 1024, 1)
    out["dry_run"] = dry_run
    if not dry_run:
        con.commit()
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=RETAIN_DAYS, help="마감 후 이 일수가 지난 공고의 원문·캡처를 지운다")
    ap.add_argument("--prune-captures", action="store_true", help="원문 HTML이 있는 공고의 캡처도 지운다")
    ap.add_argument("--dry-run", action="store_true", help="지우지 않고 지울 양만 보여 준다")
    a = ap.parse_args()
    print(prune(retain_days=a.days, prune_captures=a.prune_captures, dry_run=a.dry_run))
