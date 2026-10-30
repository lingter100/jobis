"""매일 자동 실행용 수집 파이프라인.  python -m collector.daily

스케줄러(작업 스케줄러·cron 등)가 하루 한 번 이상 이것만 부르면 된다. 순서:
  출처별 목록 수집 → 출처 간 중복 묶기 → 공고 원문 수집(새 공고·바뀐 공고·오래된 원문)
  → 첨부파일 자소서 문항(잡알리오 입사지원서 PDF) → 큰 원문 이미지 미리 줄이기 → 시맨틱 검색 벡터(새 공고만)
  → 오래된 데이터 정리
  → 팀 공유 MySQL로 올리기(COLLECTOR_PUBLISH=1일 때) → 실행 보고서(data/reports/) → 문제가 있으면 알림(COLLECTOR_ALERT_WEBHOOK)

운영 안전장치 (개인 프로젝트에서 실행이 8일간 멈췄는데 아무도 몰랐던 사고에서 나온 것)
- 잠금 파일: 앞 실행이 아직 돌고 있으면 건너뛴다. 잠금 주인이 STALE_HOURS보다 오래 돌았으면 멈춘 것으로 보고 정리한다.
- 전체 시간 제한: HARD_LIMIT_MIN을 넘기면 실패 보고서와 알림을 남기고 스스로 끝낸다. 다음 실행이 이어서 받는다.
- 조용한 실패 금지: 출처 실패, 지난번엔 받았는데 이번엔 0건, 원문 오류가 많음 → 보고서에 경고, 알림, 종료 코드 1.
- 실행이 아예 안 도는 경우는 collector.health가 따로 잡는다.
"""
import json
import os
import sys
import threading
import time
import traceback
from datetime import datetime

from . import alert, attachments, cleanup, db, dedup, details, procutil, quality, shared_db
from .config import load_env
from .run import collect

DATA = db.DB_PATH.parent
LOCK = DATA / "daily.lock"
REPORTS = DATA / "reports"
KEEP_REPORTS = 60
STALE_HOURS = 4
REFRESH_DAYS = 7          # 받은 지 일주일 지난 원문은 다시 받는다 (마감일은 그대로 두고 내용만 고친 공고)
DETAIL_ERROR_RATE = 0.05  # 원문 오류가 이 비율을 넘으면 경고 (사이트 구조가 바뀌었을 수 있음)
# 브라우저로 원문을 읽는 데 쓰는 최대 시간(분). 넘으면 남은 공고는 다음 실행으로 넘기고 문항·정리·올리기를 계속한다
DETAIL_BUDGET_MIN = 45


def _hard_limit_min():
    return int(load_env().get("COLLECTOR_HARD_LIMIT_MIN") or 150)


def _acquire_lock():
    """잠금을 얻으면 True. 앞 실행이 살아 있으면 False."""
    if LOCK.exists():
        try:
            pid = int(LOCK.read_text().strip())
        except ValueError:
            pid = None
        age_h = (time.time() - LOCK.stat().st_mtime) / 3600
        if pid and procutil.alive(pid):
            if age_h < STALE_HOURS or "python" not in procutil.image_name(pid).lower():
                return False
            print(f"앞 실행(pid {pid})이 {age_h:.1f}시간째 끝나지 않아 멈춘 것으로 보고 종료합니다.", flush=True)
            procutil.terminate(pid)
            alert.send("멈춘 실행 정리", [f"앞 실행이 {age_h:.1f}시간 동안 끝나지 않아 강제 종료함"])
        LOCK.unlink(missing_ok=True)
    LOCK.parent.mkdir(parents=True, exist_ok=True)
    LOCK.write_text(str(os.getpid()))
    return True


def _watchdog(stamp):
    limit = _hard_limit_min()

    def fire():
        msg = f"{limit}분 안에 끝나지 않아 중단함. 다음 실행이 이어서 받습니다."
        _write(stamp, {"at": stamp, "status": "timeout", "warnings": [msg]}, failed=True)
        alert.send("매일 실행 시간 초과", [msg])
        LOCK.unlink(missing_ok=True)
        os._exit(3)

    timer = threading.Timer(limit * 60, fire)
    timer.daemon = True
    timer.start()
    return timer


# 지난번 이후 새로 생긴 것만 확인하는 출처. 새 공고가 없는 날은 0건이 정상이라,
# INCREMENTAL_QUIET_DAYS 동안 계속 0건일 때만 경고한다 (데모데이: 마지막 번호 다음부터 확인)
INCREMENTAL_SOURCES = {"demoday"}
INCREMENTAL_QUIET_DAYS = 3


def _zero_warnings(con, results, started):
    """지난번에는 받았는데 이번에 0건인 출처 (사이트 구조 변경·차단 의심)."""
    warnings = []
    for item in results:
        for name, (fetched, _new) in item["result"].items():
            if fetched:
                continue
            prev = con.execute("SELECT fetched, started FROM runs WHERE source = ? AND started < ? AND fetched > 0 "
                               "ORDER BY id DESC LIMIT 1", (name, started)).fetchone()
            if not prev:
                continue
            if name in INCREMENTAL_SOURCES:
                quiet_days = (datetime.fromisoformat(started) - datetime.fromisoformat(prev[1])).days
                if quiet_days < INCREMENTAL_QUIET_DAYS:
                    continue
                warnings.append(f"{name}: {quiet_days}일째 새 공고 0건")
            else:
                warnings.append(f"{name}: 이번 0건 (지난번 {prev[0]}건)")
    return warnings


def _health_warnings(con, started):
    """그룹사 사이트별 상태: 표시 총계보다 적게 받았거나 실패 (robots.txt 차단은 알려진 구멍이라 뺀다)."""
    return [f"{src}: {(err or '총계 미달')[:80]}" for src, err in con.execute(
        "SELECT source, error FROM source_health WHERE ok = 0 AND last_run >= ? "
        "AND COALESCE(error, '') NOT LIKE '%robots%'", (started,))]


def _publish(con):
    """수집 결과를 팀 공유 MySQL에 올린다. 실패해도 로컬 수집 결과는 그대로이고 다음 실행이 이어서 올린다."""
    try:
        remote = shared_db.connect_remote()
        try:
            return shared_db.publish(con, remote)
        finally:
            remote.close()
    except Exception as e:
        traceback.print_exc()
        return {"error": str(e)[:200]}


def _render(report):
    L = [f"# 공고 수집 보고서 {report['at']}", "", f"- 소요: {report.get('total_sec', 0):.0f}초",
         f"- 상태: {'문제 있음' if report.get('warnings') else '정상'}", ""]
    if report.get("warnings"):
        L += ["## 확인 필요", ""] + [f"- {w}" for w in report["warnings"]] + [""]
    L += ["## 출처별 수집", "| 출처 | 결과 | 받은 수 / 새 공고 | 소요(초) |", "|---|---|---|---|"]
    for item in report.get("sources", []):
        if item["status"] == "ok":
            for name, (f, n) in item["result"].items():
                L.append(f"| {name} | 성공 | {f} / {n} | {item['sec']} |")
        else:
            label = "건너뜀" if item["status"] == "skipped" else "**실패**"
            L.append(f"| {item['source']} | {label}: {(item['error'] or '')[:60]} | - | {item['sec']} |")
    if report.get("dedup"):
        d = report["dedup"]
        L += ["", "## 중복 묶기", f"- 공고 {d['postings']}건 → 고유 {d['groups']}건"]
    if report.get("details"):
        L += ["", "## 공고 원문", f"- {json.dumps(report['details'], ensure_ascii=False)}"]
    if report.get("semantic"):
        L += ["", "## 시맨틱 검색 색인", f"- {json.dumps(report['semantic'], ensure_ascii=False)}"]
    if report.get("images"):
        L += ["", "## 원문 이미지 미리 줄이기", f"- {json.dumps(report['images'], ensure_ascii=False)}"]
    if report.get("questions"):
        L += ["", "## 자소서 문항 (첨부파일)", f"- {json.dumps(report['questions'], ensure_ascii=False)}"]
    if report.get("cleanup"):
        L += ["", "## 정리", f"- {json.dumps(report['cleanup'], ensure_ascii=False)}"]
    if report.get("quality"):
        q = dict(report["quality"])
        examples = q.pop("new_examples", [])
        L += ["", f"## 오늘 새 공고 {q.get('new_postings', 0)}건 (다른 출처에서 먼저 본 공고 제외)",
              f"- 기업 형태: {json.dumps(q.pop('new_by_company_type', {}), ensure_ascii=False)}"]
        L += [f"- {e}" for e in examples]
        L += ["", "## 화면 품질 (진행 중 공고)", f"- {json.dumps(q, ensure_ascii=False)}"]
    if report.get("publish"):
        L += ["", "## 공유 DB 올리기", f"- {json.dumps(report['publish'], ensure_ascii=False)}"]
    if report.get("totals"):
        L += ["", "## 누적 공고", f"- {json.dumps(report['totals'], ensure_ascii=False)}"]
    return "\n".join(L) + "\n"


def _warm_images(con):
    """진행 중 공고 원문의 큰 이미지를 미리 줄여 둔다 (첫 방문자가 수 MB 이미지를 기다리지 않게)."""
    from app import images  # API 쪽 모듈 (수집 단계에서만 쓴다)
    rows = ((details.slim(h),) for (h,) in con.execute(
        "SELECT d.html FROM posting_details d JOIN postings p ON p.id = d.posting_id "
        "WHERE d.status = 'ok' AND (p.due_date IS NULL OR p.due_date >= strftime('%Y%m%d', 'now', 'localtime'))"))
    try:
        return images.warm(con, rows)
    except Exception as e:  # 이미지 준비는 실패해도 수집 결과에는 영향이 없다
        traceback.print_exc()
        return {"error": str(e)[:200]}


def _update_semantic(con):
    """시맨틱 검색 벡터를 새 공고·바뀐 공고만 계산한다 (증분 색인)."""
    from datetime import date

    from app import semantic
    from app.job_postings import list_job_postings
    try:
        return semantic.update(con, list_job_postings(con, since=date.today()))
    except Exception as e:  # 검색 색인은 실패해도 수집 결과에는 영향이 없다
        traceback.print_exc()
        return {"error": str(e)[:200]}


def _summary(q):
    """정상 실행 뒤 팀 채널에 보내는 한 줄 요약 (COLLECTOR_DAILY_SUMMARY=1일 때)."""
    types = ", ".join(f"{k} {v}" for k, v in sorted((q.get("new_by_company_type") or {}).items(), key=lambda x: -x[1]))
    lines = [f"오늘 새 공고 {q.get('new_postings', 0)}건 ({types})" if types else f"오늘 새 공고 {q.get('new_postings', 0)}건",
             f"진행 중 {q.get('postings', 0)}건, 자소서 문항 있는 직무 {q.get('with_questions', 0)}개"]
    return "정상 수집", lines + (q.get("new_examples") or [])[:5]


def _last_quality():
    """가장 최근 정상 보고서의 품질 지표 (없으면 None)."""
    for path in sorted(REPORTS.glob("run_*.json"), reverse=True):
        if "_FAILED" in path.name:
            continue
        try:
            return json.loads(path.read_text(encoding="utf-8")).get("quality")
        except (OSError, ValueError):
            continue
    return None


def _write(stamp, report, failed=False):
    REPORTS.mkdir(parents=True, exist_ok=True)
    base = REPORTS / (f"run_{stamp}" + ("_FAILED" if failed else ""))
    base.with_suffix(".json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    base.with_suffix(".md").write_text(_render(report), encoding="utf-8")
    # 보고서는 최근 것만 남긴다
    for old in sorted(REPORTS.glob("run_*.md"))[:-KEEP_REPORTS]:
        old.unlink(missing_ok=True)
        old.with_suffix(".json").unlink(missing_ok=True)
    return base.with_suffix(".md")


def main(args=()):
    if not _acquire_lock():
        print("앞 실행이 아직 진행 중이라 건너뜁니다.", flush=True)
        return 0
    stamp = datetime.now().strftime("%Y%m%d_%H%M")
    _watchdog(stamp)
    t0, started = time.time(), db.now()
    report = {"at": stamp, "warnings": []}
    try:
        con = details.connect()
        names = [a for a in args if not a.startswith("--")]
        report["sources"] = collect(con, names)
        from collector import company_logos
        try:
            from collector import logo_queue
            report["new_company_logos"] = logo_queue.process(con, collect=company_logos.run, budget=30)
            report["company_logos"] = company_logos.run(con)
        except Exception as e:
            report["company_logos"] = {"error": type(e).__name__}
        report["warnings"] += [f"{i['source']}: 실패 — {i['error']}" for i in report["sources"] if i["status"] == "failed"]
        report["warnings"] += _zero_warnings(con, report["sources"], started)
        report["warnings"] += _health_warnings(con, started)
        from collector import application_resolver
        report["application_destinations"] = application_resolver.collect(con,limit=30,budget=60)
        report["dedup"] = dedup.build(con)
        if "--skip-details" not in args:
            res = details.run(con, workers=4, active_only=True, refresh_days=REFRESH_DAYS, budget_sec=DETAIL_BUDGET_MIN * 60)
            report["details"] = res
            if res["targets"] and res["error"] / res["targets"] > DETAIL_ERROR_RATE:
                report["warnings"].append(f"원문 오류 {res['error']}/{res['targets']}건 (사이트 구조 변경 의심)")
            report["questions"] = attachments.run(con)
            report["images"] = _warm_images(con)
            report["semantic"] = _update_semantic(con)
        report["cleanup"] = cleanup.prune(con)
        report["totals"] = dict(con.execute("SELECT source, COUNT(*) FROM postings GROUP BY source").fetchall())
        report["quality"] = quality.snapshot(con)
        report["warnings"] += quality.drop_warnings(report["quality"], _last_quality())
        if load_env().get("COLLECTOR_PUBLISH") == "1":
            report["publish"] = _publish(con)
            if "error" in report["publish"]:
                report["warnings"].append(f"공유 DB 올리기 실패: {report['publish']['error']}")
    except Exception as e:
        traceback.print_exc()
        report["warnings"].append(f"매일 실행 중단: {e}")
    finally:
        report["total_sec"] = round(time.time() - t0, 1)
        path = _write(stamp, report)
        print(f"보고서: {path}", flush=True)
        if report["warnings"]:
            alert.send("확인이 필요합니다", report["warnings"][:15] + [f"보고서: {path}"])
        elif load_env().get("COLLECTOR_DAILY_SUMMARY") == "1" and report.get("quality"):
            alert.send(*_summary(report["quality"]))
        LOCK.unlink(missing_ok=True)
    return 1 if report["warnings"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
