"""공고 분석 결과 조회: 개발 수집 DB의 로컬 분석을 먼저, 없으면 중앙 MySQL을 읽는다 (ADR-0055, ADR-0148).

GPU 분석 작업자(app/analysis_worker.py)가 보낸 결과는 개발 수집 DB의 posting_analysis 표에 있다.
로컬 결과도 중앙 결과와 같은 기준으로만 쓴다: 성공(ok), 지원하는 스키마, 분석 당시 주소 = 지금 공고 주소.
"""
import json
import sqlite3

from app.ai import central_analysis
from app.ai.v3_payload import SCHEMA_VERSIONS


def local_results(con, local_rows):
    """{행 ID: 중앙 조회와 같은 모양의 결과}. 표가 없거나 맞는 성공 결과가 없으면 빠진다."""
    ids = [r["id"] for r in local_rows]
    if not ids:
        return {}
    try:
        found = con.execute(
            "SELECT a.posting_id, a.run, a.model, a.prompt_version, a.postprocess_version, a.input_mode, a.input_url,"
            " a.analyzed_at, a.label, p.url FROM posting_analysis a JOIN postings p ON p.id = a.posting_id"
            f" WHERE a.status = 'ok' AND a.posting_id IN ({','.join('?' * len(ids))})", ids).fetchall()
    except sqlite3.OperationalError as exc:
        if "no such table" in str(exc):
            return {}
        raise
    urls = {r["id"]: r.get("url") for r in local_rows}
    out = {}
    for pid, run, model, prompt, post, mode, input_url, analyzed_at, label, url in found:
        # 원문 주소가 바뀐 공고에는 붙이지 않는다(null 주소도 일치로 보지 않는다)
        if not url or url != input_url or urls.get(pid) != url:
            continue
        try:
            value = json.loads(label) if label else None
        except (ValueError, TypeError, RecursionError):
            value = None
        if not isinstance(value, dict) or value.get("schema_version") not in SCHEMA_VERSIONS:
            continue
        out[pid] = {"run": run, "model": model, "promptVersion": prompt, "postprocessVersion": post,
                    "inputMode": mode, "analyzedAt": analyzed_at, "inputMatchesPosting": True,
                    "status": "ok", "label": value, "error": None, "lookupState": "stored_local",
                    "inputSnapshotVerified": False, "publicationAllowed": False}
    return out


def read(local, local_rows):
    """local: local_results 결과. 나머지 행만 중앙에서 읽는다.

    중앙을 읽지 못하면 로컬 결과가 하나도 없을 때만 AnalysisUnavailable을 그대로 올린다.
    로컬 결과가 있으면 그것을 돌려주고 나머지는 확인 대기로 둔다.
    """
    rest = [r for r in local_rows if r["id"] not in local]
    if not rest:
        return dict(local)
    try:
        central = central_analysis.read(rest)
    except central_analysis.AnalysisUnavailable:
        if not local:
            raise
        central = {r["id"]: {"status": "pending", "label": None, "lookupState": "central_unavailable",
                             "inputMatchesPosting": None, "inputSnapshotVerified": False,
                             "publicationAllowed": False} for r in rest}
    return {**central, **local}
