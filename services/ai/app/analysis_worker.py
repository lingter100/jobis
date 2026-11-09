"""개발 공고 분석의 GPU 작업자 대기열 (S15P31B103-332, ADR-0148).

개발 사이트의 공고는 EC2 수집기(ADR-0046)가 개발 수집 DB(SQLite)에 하루 세 번 넣는다. 분석은 GPU 모델이 하지만
GPU 서버는 들어오는 연결을 받지 못한다. 그래서 GPU 작업자가 ADR-0143 터널로 이 서비스에 먼저 접속해
1) 분석이 없는 진행 중 직무 공고 목록(pending)을 받아 가고, 2) 공개 상세·원문 캡처 API로 입력을 만들어 분석한 뒤,
3) 결과(results)를 보낸다. 결과는 개발 수집 DB의 posting_analysis 표에 넣고, 상세·추천은 로컬 결과를 먼저 읽는다.

- 이미 성공 분석이 있는 공고(로컬 또는 중앙 MySQL, 분석 당시 주소 = 지금 주소)는 다시 내주지 않는다.
- 모델이 실패한 공고는 RETRY_FAILED_AFTER(3일)가 지나야 다시 내준다(같은 입력의 반복 실패로 GPU를 쓰지 않게).
  원문이 아직 없어 입력을 못 만든 공고(no_input:*)는 수집기가 하루 세 번 원문을 받으므로 RETRY_NO_INPUT_AFTER(6시간) 뒤 다시 내준다.
- 결과는 저장된 공고 주소와 작업자가 본 주소가 같고, 지원하는 스키마·크기·형식 검사를 통과한 것만 저장한다.
- 성공 결과를 실패 결과로 덮지 않는다.
"""
import json
import sqlite3
import threading
import time
from datetime import datetime, timedelta

from app.ai import central_analysis
from app.ai.v3_payload import SCHEMA_VERSIONS, InvalidOutput, validate_label
from collector import analysis

RETRY_FAILED_AFTER = timedelta(days=3)
RETRY_NO_INPUT_AFTER = timedelta(hours=6)  # 개발 수집기 07:10·13:10·19:10 사이 간격보다 짧게
MAX_LABEL_BYTES = central_analysis.MAX_LABEL_BYTES
CENTRAL_CACHE_SEC = 600
_central_lock = threading.Lock()
_central = {"at": 0.0, "keys": None}


def central_ok_keys():
    """중앙 MySQL에서 성공 분석이 있는 {(출처, 출처 공고 키, 분석 당시 주소): 후처리 버전}. 10분 동안 재사용한다.

    중앙 분석 저장소가 설정되지 않은 환경이면 빈 집합(전부 로컬에서 분석)이다. 일시 장애는 예외를 올려
    작업자가 나중에 다시 묻게 한다(중앙에 있는 결과를 중복 분석하지 않게).
    """
    with _central_lock:
        if _central["keys"] is not None and time.monotonic() - _central["at"] < CENTRAL_CACHE_SEC:
            return _central["keys"]
        try:
            with central_analysis._snapshot() as cur:  # 읽기 전용 스냅샷 (ADR-0055)
                cur.execute("SELECT /*+ MAX_EXECUTION_TIME(2500) */ p.source, p.source_id, a.input_url,"
                            " a.postprocess_version FROM collector_postings p"
                            " JOIN collector_posting_analysis a ON a.posting_id = p.id"
                            " WHERE a.status = 'ok' AND a.input_url = p.url")
                keys = {(r["source"], r["source_id"], r["input_url"]): r["postprocess_version"] for r in cur.fetchall()}
        except central_analysis.AnalysisUnavailable as exc:
            if exc.code != "ANALYSIS_SOURCE_NOT_CONFIGURED":
                raise
            keys = {}
        _central.update(at=time.monotonic(), keys=keys)
        return keys


def _local_state(con, ids):
    out = {}
    try:
        for i in range(0, len(ids), 900):
            part = ids[i:i + 900]
            for pid, status, input_url, analyzed_at, error, version in con.execute(
                    "SELECT posting_id, status, input_url, analyzed_at, error, postprocess_version FROM posting_analysis"
                    f" WHERE posting_id IN ({','.join('?' * len(part))})", part):
                out[pid] = (status, input_url, analyzed_at, error, version)
    except sqlite3.OperationalError as exc:
        if "no such table" not in str(exc):
            raise
    return out


def _recent(stamp, now, error=None):
    wait = RETRY_NO_INPUT_AFTER if str(error or "").startswith("no_input:") else RETRY_FAILED_AFTER
    try:
        return now - datetime.fromisoformat(str(stamp).replace("T", " ")[:19]) < wait
    except ValueError:
        return False


def pending(con, items, central_keys, limit, now=None, reanalyze=()):
    """진행 중 공고 목록(items) 중 분석이 필요한 직무 공고. 최근에 처음 본 공고부터 돌려준다.

    reanalyze에 후처리 버전(예: v3.5)을 주면, 분석이 없는 직무를 모두 준 뒤 남는 자리에 그 버전으로만 분석된 직무도
    다시 분석 대상으로 준다(reason=stale). 새 모델·후처리를 채택했을 때 GPU가 비는 시간에 옛 분석을 바꾸는 용도다.
    목록에 없는 버전(예: v4 계열)은 건드리지 않는다.
    """
    reanalyze = set(reanalyze or ())
    version_of = central_keys.get if isinstance(central_keys, dict) else (lambda _key: None)
    now = now or datetime.now()
    positions = [(pos["rowId"], pos["id"], item["id"]) for item in items for pos in item["positions"] if pos.get("rowId")]
    ids = [rid for rid, _, _ in positions]
    rows = {}
    for i in range(0, len(ids), 900):
        part = ids[i:i + 900]
        for rid, source, source_id, url in con.execute(
                f"SELECT id, source, source_id, url FROM postings WHERE id IN ({','.join('?' * len(part))})", part):
            rows[rid] = (source, source_id, url)
    local = _local_state(con, ids)
    out, stale, seen = [], [], set()
    for rid, position_id, posting_id in sorted(positions, key=lambda p: -p[0]):
        row = rows.get(rid)
        if row is None or rid in seen:
            continue
        source, source_id, url = row
        # 목록 캐시와 지금 행이 다르면(행 번호 재사용) 내주지 않는다
        if not url or position_id != f"{source}-{source_id}-1":
            continue
        item = {"rowId": rid, "positionId": position_id, "postingId": posting_id, "source": source, "url": url}
        state = local.get(rid)
        if state and state[1] == url and state[0] == "ok":
            if state[4] in reanalyze:
                seen.add(rid)
                stale.append({**item, "reason": "stale"})
            continue
        if state and state[1] == url and _recent(state[2], now, state[3]):
            continue
        key = (source, source_id, url)
        if key in central_keys:
            if reanalyze and version_of(key) in reanalyze:
                seen.add(rid)
                stale.append({**item, "reason": "stale"})
            continue
        seen.add(rid)
        out.append({**item, "reason": "missing"})
    missing = len(out)
    out += stale
    return out[:limit], len(out), {"missing": missing, "stale": len(stale)}


def _check_label(label):
    if not isinstance(label, dict) or label.get("schema_version") not in SCHEMA_VERSIONS:
        return "unsupported_schema"
    if len(json.dumps(label, ensure_ascii=False).encode()) > MAX_LABEL_BYTES:
        return "label_too_large"
    try:
        validate_label(label)
    except (InvalidOutput, ValueError, TypeError, KeyError):
        return "invalid_label"
    return None


def store(con, run, model, prompt_version, postprocess_version, items, now=None):
    """작업자 결과를 posting_analysis에 넣는다. {"stored": n, "rejected": {사유: n}}."""
    analysis.ensure(con)
    stamp = (now or datetime.now()).strftime("%Y-%m-%d %H:%M:%S")
    stored, rejected = 0, {}

    def reject(reason):
        rejected[reason] = rejected.get(reason, 0) + 1

    rows = []
    for it in items:
        row = con.execute("SELECT url FROM postings WHERE id = ?", (it["rowId"],)).fetchone()
        if row is None:
            reject("posting_missing")
            continue
        if not row[0] or row[0] != it["url"]:
            reject("url_mismatch")  # 작업자가 본 뒤 공고 주소가 바뀌었다
            continue
        status, label, error = it["status"], it.get("label"), it.get("error")
        if status == "ok":
            problem = _check_label(label)
            if problem:
                status, label, error = "failed", None, problem
        else:
            label, error = None, (error or "model_failed")[:200]
        old = con.execute("SELECT status, input_url FROM posting_analysis WHERE posting_id = ?",
                          (it["rowId"],)).fetchone()
        if status != "ok" and old and old[0] == "ok" and old[1] == it["url"]:
            reject("keeps_existing_ok")
            continue
        rows.append((it["rowId"], run, status, model, prompt_version, postprocess_version, it["url"],
                     it.get("inputMode"), json.dumps(label, ensure_ascii=False) if label else None, None,
                     error if status != "ok" else None, it.get("analyzedAt") or stamp, stamp))
        stored += status == "ok"
    con.executemany("""INSERT INTO posting_analysis VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(posting_id) DO UPDATE SET run=excluded.run, status=excluded.status, model=excluded.model,
          prompt_version=excluded.prompt_version, postprocess_version=excluded.postprocess_version,
          input_url=excluded.input_url, input_mode=excluded.input_mode, label=excluded.label, stats=excluded.stats,
          error=excluded.error, analyzed_at=excluded.analyzed_at, imported_at=excluded.imported_at""", rows)
    con.commit()
    return {"stored": stored, "failedRecorded": len(rows) - stored, "rejected": rejected}


def summary(con):
    """작업자·관리자 확인용 집계 (원문·결과 내용 없이 개수만)."""
    try:
        rows = con.execute("SELECT status, COUNT(*), MAX(imported_at) FROM posting_analysis GROUP BY status").fetchall()
    except sqlite3.OperationalError:
        rows = []
    return {"local": {s: n for s, n, _ in rows}, "lastImportedAt": max((t for _, _, t in rows if t), default=None)}
