"""중앙에 이미 저장된 공개 분석 결과의 읽기 전용 소비자 (ADR-0055).

수집기의 숫자 행 번호는 DB 사이에서 공유하지 않는다. 출처·출처 공고 키를
대소문자까지 대조하고, 원문 URL이 바뀐 결과는 반환하지 않는다.
"""
import json
import ssl
import threading
from collections import defaultdict
from contextlib import contextmanager

import pymysql

from collector.config import load_env

from .v3_payload import SCHEMA_VERSIONS

MAX_POSITIONS = 128
MAX_LABEL_BYTES = 524288
_slots = threading.BoundedSemaphore(4)


class AnalysisUnavailable(Exception):
    """DB 접속 상세·비밀값을 HTTP 응답이나 로그로 보내지 않는다."""

    def __init__(self, code="ANALYSIS_SOURCE_UNAVAILABLE"):
        self.code = code
        super().__init__(code)


def _connect():
    env = load_env()
    names = ("HOST", "USER", "PASSWORD", "DATABASE")
    if any(not env.get("POSTING_ANALYSIS_MYSQL_" + name) for name in names):
        raise AnalysisUnavailable("ANALYSIS_SOURCE_NOT_CONFIGURED")
    try:
        return pymysql.connect(
            host=env["POSTING_ANALYSIS_MYSQL_HOST"],
            port=int(env.get("POSTING_ANALYSIS_MYSQL_PORT") or 3306),
            user=env["POSTING_ANALYSIS_MYSQL_USER"],
            password=env["POSTING_ANALYSIS_MYSQL_PASSWORD"],
            database=env["POSTING_ANALYSIS_MYSQL_DATABASE"],
            ssl=ssl.create_default_context(cafile=env.get("POSTING_ANALYSIS_MYSQL_CA_FILE") or None),
            charset="utf8mb4", cursorclass=pymysql.cursors.DictCursor,
            connect_timeout=3, read_timeout=3, write_timeout=3, autocommit=False,
        )
    except (pymysql.MySQLError, OSError, ValueError) as exc:
        raise AnalysisUnavailable() from exc


@contextmanager
def _snapshot():
    if not _slots.acquire(blocking=False):
        raise AnalysisUnavailable("ANALYSIS_SOURCE_BUSY")
    con = None
    try:
        con = _connect()
        with con.cursor() as cur:
            cur.execute("SET SESSION TRANSACTION READ ONLY")
            cur.execute("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
            yield cur
    except (pymysql.MySQLError, OSError) as exc:
        raise AnalysisUnavailable() from exc
    finally:
        try:
            if con is not None:
                try:
                    con.rollback()
                except (pymysql.MySQLError, OSError):
                    pass
                con.close()
        finally:
            _slots.release()


def _fetch(keys):
    """한 공고의 직무를 묶어 읽는다. 동기화 완료 시점과 같은 스냅샷을 사용한다."""
    with _snapshot() as cur:
        cur.execute("SELECT MAX(published_at) AS watermark FROM collector_publish")
        watermark = cur.fetchone()["watermark"]
        predicates = " OR ".join("(BINARY p.source=%s AND BINARY p.source_id=%s)" for _ in keys)
        cur.execute(
            "SELECT /*+ MAX_EXECUTION_TIME(1500) */ p.source,p.source_id,p.url,p.synced_at AS posting_synced_at,"
            "a.posting_id,a.status,a.run,a.model,a.prompt_version,a.postprocess_version,a.input_url,a.input_mode,"
            "a.analyzed_at,a.synced_at AS analysis_synced_at,LEFT(a.error,1000) AS error,"
            "IF(OCTET_LENGTH(a.label)<=%s,a.label,NULL) AS label,"
            "OCTET_LENGTH(a.label)>%s AS label_too_large "
            "FROM collector_postings p LEFT JOIN collector_posting_analysis a ON a.posting_id=p.id "
            f"WHERE {predicates} LIMIT %s",
            (MAX_LABEL_BYTES, MAX_LABEL_BYTES, *(part for key in keys for part in key), 2 * len(keys) + 1),
        )
        rows = cur.fetchall()
        if len(rows) > 2 * len(keys):
            raise AnalysisUnavailable("ANALYSIS_SOURCE_AMBIGUOUS")
    return rows, watermark


def _pending(reason):
    return {"status": "pending", "label": None, "lookupState": reason, "inputMatchesPosting": None}


def _failed(reason, matches=None):
    return {"status": "failed", "label": None, "error": reason, "inputMatchesPosting": matches}


def _result(row, current_url, watermark):
    if watermark is None or row["posting_synced_at"] > watermark or (
        row["analysis_synced_at"] is not None and row["analysis_synced_at"] > watermark
    ):
        return _pending("sync_in_progress")
    if row["posting_id"] is None:
        return _pending("analysis_missing")
    # null은 일치로 승격하지 않는다. URL 일치는 본문·이미지 snapshot 일치 증명이 아니다.
    matches = bool(current_url and row["input_url"] and current_url == row["url"] == row["input_url"])
    meta = {"run": row["run"], "model": row["model"], "promptVersion": row["prompt_version"],
            "postprocessVersion": row["postprocess_version"], "inputMode": row["input_mode"],
            "analyzedAt": row["analyzed_at"], "inputMatchesPosting": matches}
    if not matches:
        return {**meta, **_failed("ANALYSIS_INPUT_MISMATCH", False)}
    if row["status"] == "failed":
        return {**meta, "status": "failed", "label": None, "error": row["error"] or "ANALYSIS_MODEL_FAILED"}
    try:
        label = json.loads(row["label"]) if row["label"] else None
    except (ValueError, TypeError, RecursionError):
        label = None
    if row["status"] != "ok" or row["label_too_large"] or not isinstance(label, dict) or (
        label.get("schema_version") not in SCHEMA_VERSIONS
    ):
        return {**meta, **_failed("ANALYSIS_INVALID_RESULT", True)}
    return {**meta, "status": "ok", "label": label, "error": None, "lookupState": "stored"}


def read(local_rows):
    """로컬 id/source/source_id/url 행을 받아 {로컬 행 ID: 결과}로 반환한다."""
    if not local_rows:
        return {}
    if len(local_rows) > MAX_POSITIONS:
        raise AnalysisUnavailable("ANALYSIS_POSITION_LIMIT")
    keys = list(dict.fromkeys((r["source"], r["source_id"]) for r in local_rows))
    rows, watermark = _fetch(keys)
    by_key = defaultdict(list)
    for row in rows:
        by_key[(row["source"], row["source_id"])].append(row)
    result = {}
    for local in local_rows:
        matches = by_key[(local["source"], local["source_id"])]
        if len(matches) > 1:
            value = _failed("ANALYSIS_IDENTITY_CONFLICT")
        elif not matches:
            value = _pending("posting_missing")
        else:
            value = _result(matches[0], local["url"], watermark)
        result[local["id"]] = {**value, "inputSnapshotVerified": False, "publicationAllowed": False}
    return result
