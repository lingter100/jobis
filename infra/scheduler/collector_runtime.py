"""기존 수집기의 개발 서비스 운영 진입점. 파서·모델·공유 DB는 변경하지 않는다."""
import argparse
import contextlib
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import signal
import sqlite3
import sys
import uuid

SOURCES = {"rallit", "alio", "work24", "work24_api", "groups", "ats", "careerlink", "applyin", "demoday"}
OWNER = "ec2-dev-collector.v1"


def utcnow():
    return datetime.now(timezone.utc)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporary, path)


@contextlib.contextmanager
def operation_lock(directory):
    """프로세스가 비정상 종료돼도 OS가 회수하는 별도 SQLite 쓰기 잠금."""
    directory.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(directory / "operation-lock.db", timeout=0)
    try:
        con.execute("BEGIN IMMEDIATE")
        yield
    finally:
        con.rollback()
        con.close()


def parse_sources(value):
    names = [name.strip() for name in value.split(",") if name.strip()]
    if not names or len(names) != len(set(names)) or set(names) - SOURCES:
        raise ValueError("수집 출처는 지원하는 이름을 중복 없이 지정해야 합니다")
    return names


def enable(data):
    directory = data / "collector_operations"
    with operation_lock(directory):
        marker = directory / "owner.json"
        if marker.exists():
            if read_json(marker).get("owner") != OWNER:
                raise ValueError("다른 작성자의 데이터입니다")
            return {"enabled": True, "already_enabled": True}
        database = data / "jobs.db"
        source = sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)
        backup = directory / "backups" / (utcnow().strftime("%Y%m%dT%H%M%SZ") + ".db")
        backup.parent.mkdir(parents=True, exist_ok=True)
        try:
            count = source.execute("SELECT COUNT(*) FROM postings").fetchone()[0]
            if not count:
                raise ValueError("기존 공고가 있는 개발 DB를 먼저 준비해야 합니다")
            target = sqlite3.connect(backup)
            try:
                source.backup(target)
                if target.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise ValueError("초기 백업 검증 실패")
            finally:
                target.close()
        finally:
            source.close()
        value = {"owner": OWNER, "enabled_at": utcnow().isoformat(), "backup": str(backup), "seed_postings": count}
        write_json(marker, value)
        return value


def classify(report):
    if report.get("fatal") or not report.get("completed"):
        return "failed"
    sources = report.get("sources", [])
    if not any(row["status"] == "ok" for row in sources):
        return "failed"
    detail = report.get("details", {})
    processed = sum(detail.get(key, 0) for key in ("ok", "empty", "blocked", "error"))
    if (any(row["status"] != "ok" for row in sources)
            or report.get("source_health_errors", 0)
            or any(row["state"] == "unconfigured" for row in report.get("source_observations", []))
            or not report.get("fresh_postings", 0)
            or detail.get("error", 0) or detail.get("blocked", 0) or detail.get("empty", 0)
            or processed < detail.get("targets", 0)):
        return "degraded"
    return "ok"


def source_observations(con, names, since=None):
    """기존 수집 기록을 분류한다. 빈 결과를 차단이나 정상 공급으로 추정하지 않는다."""
    rows = con.execute("SELECT source, last_run, fetched, ok, error FROM source_health ORDER BY source").fetchall()
    result = []
    for source, stamp, fetched, ok, error in rows:
        selected = source in names or (source.startswith("group:") and "groups" in names) or (source.startswith("alio_") and "alio" in names) or (source in {"recruiter", "greeting"} and "ats" in names)
        if not selected or (since is not None and (not stamp or stamp < since)):
            continue
        message = error or ""
        if ok:
            state = "observed" if fetched else "zero_results"
        elif "No such file or directory: 'curl'" in message:
            state = "dependency_missing"
        elif "robots.txt 받기 실패" in message:
            state = "transport_error"
        elif "robots" in message.lower() and ("차단" in message or "Disallow" in message):
            state = "policy_blocked"
        else:
            state = "collector_error"
        result.append({"source": source, "state": state, "last_run": stamp, "fetched": fetched})
    for name in names:
        if name in {"careerlink", "applyin"}:
            count = con.execute("SELECT COUNT(*) FROM watch_targets WHERE platform=?", (name,)).fetchone()[0]
            if not count:
                result = [row for row in result if row["source"] != name]
                result.append({"source": name, "state": "unconfigured", "targets": 0})
    return result


def inspect_sources(data, names):
    with contextlib.closing(sqlite3.connect((data / "jobs.db").resolve().as_uri() + "?mode=ro", uri=True)) as con:
        return {"checked_at": utcnow().isoformat(), "source_observations": source_observations(con, names)}


def collect_existing(data, names, detail_limit, detail_source):
    # 배포 AI 이미지에 있는 생산자 코드를 그대로 호출한다. 학습·GPU·publish는 호출하지 않는다.
    from collector import db, dedup, details
    from collector.run import collect
    con = details.connect()
    started = db.now()
    try:
        sources = collect(con, names)
        dedup.build(con)
        detail = details.run(con, source=detail_source, workers=2, limit=detail_limit,
                             active_only=True, refresh_days=7, budget_sec=900)
        fresh = con.execute("SELECT COUNT(*) FROM postings WHERE last_seen>=?", (started,)).fetchone()[0]
        new = con.execute("SELECT COUNT(*) FROM postings WHERE first_seen>=?", (started,)).fetchone()[0]
        errors = con.execute("SELECT COUNT(*) FROM source_health WHERE last_run>=? AND ok=0", (started,)).fetchone()[0]
        # 원문·원문 URL·예외 전문은 상태 파일에 넣지 않는다.
        return {"completed": True, "sources": [{key: row[key] for key in ("source", "status", "result", "sec")} for row in sources],
                "details": detail, "fresh_postings": fresh, "new_postings": new,
                "total_postings": con.execute("SELECT COUNT(*) FROM postings").fetchone()[0],
                "source_health_errors": errors, "source_observations": source_observations(con, names, started)}
    finally:
        con.close()


def execute(data, names, detail_limit, detail_source, revision, backend=collect_existing):
    directory = data / "collector_operations"
    with operation_lock(directory):
        if read_json(directory / "owner.json").get("owner") != OWNER:
            raise ValueError("개발 수집 운영 활성화 기록이 없습니다")
        path = directory / "status.json"
        previous = read_json(path) if path.exists() else {}
        report = {"run_id": uuid.uuid4().hex, "revision": revision, "requested_sources": names,
                  "started_at": utcnow().isoformat(), "outcome": "running",
                  "last_success_at": previous.get("last_success_at"), "last_success_sources": previous.get("last_success_sources", []),
                  "last_data_at": previous.get("last_data_at")}
        write_json(path, report)
        try:
            report.update(backend(data, names, detail_limit, detail_source))
        except Exception as exc:
            report["fatal"] = type(exc).__name__
        report["finished_at"] = utcnow().isoformat()
        report["outcome"] = classify(report)
        if report["outcome"] == "ok":
            report["last_success_at"] = report["finished_at"]
            report["last_success_sources"] = names
        if report.get("fresh_postings", 0):
            report["last_data_at"] = report["finished_at"]
        write_json(directory / "runs" / (report["run_id"] + ".json"), report)
        write_json(path, report)
        return report


def status(data, now=None, max_age_hours=12, expected_sources=None):
    path = data / "collector_operations" / "status.json"
    if not path.exists():
        return {"healthy": False, "reason": "no_run"}
    report = read_json(path)
    now = now or utcnow()
    stamp = datetime.fromisoformat(report["last_success_at"]) if report.get("last_success_at") else None
    fresh = bool(stamp and stamp.tzinfo and timedelta(0) <= now - stamp <= timedelta(hours=max_age_hours))
    scope_verified = expected_sources is None or set(expected_sources) <= set(report.get("last_success_sources", []))
    running = report["outcome"] == "running"
    active = running and now - datetime.fromisoformat(report["started_at"]) < timedelta(hours=2)
    return {**report, "healthy": fresh and scope_verified and (report["outcome"] == "ok" or active),
            "reason": "unverified_source_scope" if not scope_verified else "running" if active else report["outcome"] if fresh else "no_recent_success"}


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=("enable", "run", "status", "inspect"))
    parser.add_argument("--sources", default=os.environ.get("JOBIS_COLLECTOR_SOURCES", "rallit,alio,groups,work24,demoday,ats,careerlink,applyin"))
    parser.add_argument("--detail-limit", type=int, default=600)
    parser.add_argument("--detail-source")
    args = parser.parse_args(argv)
    if os.environ.get("JOBIS_COLLECTOR_ENV") != "dev" or os.environ.get("COLLECTOR_PUBLISH") != "0":
        raise ValueError("개발 전용·공유 DB 쓰기 금지 설정이 필요합니다")
    data = Path(os.environ.get("COLLECTOR_DB_PATH", "/app/data/jobs.db")).parent
    names = parse_sources(args.sources)
    if not 1 <= args.detail_limit <= 2000:
        raise ValueError("원문 처리 한도는 1~2000입니다")
    if args.action == "enable":
        result = enable(data)
    elif args.action == "status":
        result = status(data, expected_sources=names)
    elif args.action == "inspect":
        result = inspect_sources(data, names)
    else:
        def timeout(_signum, _frame):
            raise TimeoutError("수집 실행 시간 제한")
        signal.signal(signal.SIGALRM, timeout)
        def interrupted(_signum, _frame):
            raise InterruptedError("수집 실행 중단")
        signal.signal(signal.SIGTERM, interrupted)
        signal.alarm(5400)
        result = execute(data, names, args.detail_limit, args.detail_source,
                         os.environ.get("JOBIS_COLLECTOR_REVISION", "unknown"))
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get("healthy", result.get("outcome", "ok") == "ok") else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except sqlite3.OperationalError as exc:
        print(json.dumps({"outcome": "failed", "reason": type(exc).__name__}))
        sys.exit(1)
