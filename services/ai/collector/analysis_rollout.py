"""저장 원문을 동결하고 검증된 v4 결과만 중앙 SQL에 조건부 반영한다.

snapshot은 읽기 전용, publish는 기본 dry-run이다. 원문과 이전 분석을 담은
snapshot.jsonl.gz는 비공개 경로에 보관한다. 원문 표와 기존 실패/성공 결과는
삭제하지 않으며, 실패한 새 결과로 이전 성공 결과를 덮지 않는다.
"""

import argparse
import gzip
import hashlib
import importlib
import json
import os
import re
import socket
import sqlite3
import sys
import tempfile
import time
from collections import Counter
from contextlib import closing
from pathlib import Path

from bs4 import BeautifulSoup

from app.ai import central_analysis
from app.ai.posting_source import DocumentError, effective_html, inspect_input, raw_object
from app.ai.v3_payload import validate_label
from collector import analysis
from collector.condition_audit import require_valid
from collector.config import DB_PATH
from collector.shared_db import assert_publish_complete, publish_lock

VERSION = "posting-analysis-rollout.v1"
PROMPT = "teacher-v4.4-work-conditions"
POSTPROCESS = "v4.5"
MAX_TEXT = 12000
SOURCE_COLUMNS = (
    "source", "source_id", "title", "org", "url", "posted_date", "due_date", "raw", "html", "detail_status",
)
ANALYSIS_COLUMNS = (
    "posting_id", "run", "status", "model", "prompt_version", "postprocess_version", "input_url",
    "input_mode", "label", "stats", "error", "analyzed_at", "imported_at",
)
SOURCE_SQL = (
    "SELECT p.*,d.html,d.status AS detail_status,d.fetched_at AS detail_fetched_at,"
    "d.synced_at AS detail_synced_at FROM collector_postings p "
    "JOIN collector_posting_details d ON d.posting_id=p.id "
)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str)


def digest(value):
    return hashlib.sha256(encoded(value).encode("utf-8")).hexdigest()


def file_digest(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def atomic_json(path, value):
    """진행 중인 JSON의 일부가 관찰되지 않게 같은 폴더에서 교체한다."""
    path = Path(path)
    temporary = path.with_suffix(path.suffix + ".tmp")
    try:
        temporary.write_text(encoded(value), encoding="utf-8")
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def source_digest(row):
    return digest({key: row.get(key) for key in SOURCE_COLUMNS})


def local_sources(path, row_ids=None, *, source_keys=None):
    """한 묶음의 출처 키/행 번호만 읽고 중복 출처 키는 임의로 선택하지 않는다."""
    if (row_ids is None) == (source_keys is None):
        raise ValueError("로컬 원문 조회에는 출처 키 또는 행 번호 한 묶음이 필요하다")
    selected = row_ids if row_ids is not None else source_keys
    if len(selected) > 200:
        raise ValueError("로컬 원문 조회 묶음은 최대 200개")
    if not selected:
        return {}
    with closing(sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True)) as con:
        con.row_factory = sqlite3.Row
        sql = (
            "SELECT p.*,d.html,d.status AS detail_status FROM postings p "
            "JOIN posting_details d ON d.posting_id=p.id"
        )
        if row_ids is not None:
            sql += " WHERE p.id IN (" + ",".join(["?"] * len(row_ids)) + ")"
            parameters = row_ids
        else:
            sql += " WHERE " + " OR ".join(["(p.source=? AND p.source_id=?)"] * len(source_keys))
            parameters = [value for pair in source_keys for value in pair]
        rows = con.execute(sql, parameters)
        result = {}
        for row in rows:
            row = dict(row)
            key = (row["source"], row["source_id"])
            result[key] = None if key in result else row
        return result


def manifest_item(row):
    """이미지는 추론하지 않는다. 긴 본문을 잘라 정상 입력처럼 취급하지 않는다."""
    try:
        raw = raw_object(row.get("raw") or "{}")
        body = effective_html(row.get("html") or "", raw)
        kind = inspect_input(body, raw, row["source"], row.get("url") or "")["type"]
    except (DocumentError, ValueError, TypeError):
        return None, "unavailable"
    if kind == "image":
        return None, "image_only"
    soup = BeautifulSoup(body, "html.parser")
    for tag in soup(["script", "style", "iframe", "noscript", "svg", "template"]):
        tag.decompose()
    # 문단/목록 경계를 보존해 구역 기반 의미 검사가 원문 구역을 구별하게 한다.
    for tag in soup.find_all(["br", "p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "table"]):
        tag.insert_after("\n")
    text = soup.get_text(" ")
    soup.decompose()
    text = re.sub(r"[^\S\n]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n+", "\n", text).strip()
    if not text:
        return None, "empty_text"
    if len(text) > MAX_TEXT:
        return None, "text_too_long"
    if not row.get("url"):
        return None, "missing_url"
    return {
        "id": row["id"], "source": row["source"], "org": row.get("org") or "",
        "mode": "text", "text": text, "split": "serving", "rule_questions": [],
        "meta": {"title": row.get("title"), "org": row.get("org"), "url": row["url"],
                 "posted": row.get("posted_date"), "due": row.get("due_date")},
    }, None


def freeze_record(row, previous, local):
    if local is None or source_digest(local) != source_digest(row):
        item, skip = None, "local_source_mismatch"
    else:
        item, skip = manifest_item(row) if row.get("detail_status") == "ok" else (None, "detail_not_ok")
    return {
        "type": "posting", "id": row["id"], "source": row, "source_sha256": source_digest(row),
        "previous_analysis": previous, "previous_analysis_sha256": digest(previous),
        "local_id": local["id"] if local else None, "manifest": item, "skip": skip,
    }


def snapshot(connection, local_db, directory, limit=None):
    """중앙 consistent snapshot과 개발 SQLite를 대조한 불변 입력을 만든다."""
    directory = Path(directory)
    if limit is not None and limit < 1:
        raise ValueError("입력 제한은 양수여야 한다")
    directory.mkdir(parents=True, exist_ok=False)
    counts = Counter()
    started = time.monotonic()

    def progress(state):
        atomic_json(directory / "progress.json", {
            "version": VERSION, "state": state, "processed": sum(counts.values()), "counts": dict(counts),
            "eligible_limit": limit, "elapsed_seconds": round(time.monotonic() - started, 1),
        })

    progress("running")
    try:
        with connection.cursor() as cur, gzip.open(directory / "snapshot.jsonl.gz", "xt", encoding="utf-8") as saved, (
            directory / "manifest.jsonl"
        ).open("x", encoding="utf-8") as manifest:
            cur.execute("SET TRANSACTION READ ONLY")
            cur.execute("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
            cur.execute("SELECT MAX(published_at) AS watermark FROM collector_publish")
            watermark = cur.fetchone()["watermark"]
            cur.execute("SELECT MIN(source) AS source,MIN(source_id) AS source_id FROM collector_postings "
                        "GROUP BY BINARY source,BINARY source_id HAVING COUNT(*)>1")
            ambiguous = {(row["source"], row["source_id"]) for row in cur.fetchall()}
            saved.write(encoded({"type": "header", "version": VERSION, "watermark": watermark}) + "\n")
            after = 0
            while True:
                cur.execute(SOURCE_SQL + "WHERE p.id>%s ORDER BY p.id LIMIT 200", (after,))
                rows = cur.fetchall()
                if not rows:
                    break
                local = local_sources(local_db, source_keys=[(row["source"], row["source_id"]) for row in rows])
                cur.execute("SELECT * FROM collector_posting_analysis WHERE posting_id IN (" +
                            ",".join(["%s"] * len(rows)) + ")", [row["id"] for row in rows])
                analyses = {row["posting_id"]: row for row in cur.fetchall()}
                for row in rows:
                    after = row["id"]
                    previous = analyses.get(row["id"])
                    record = freeze_record(row, previous, local.get((row["source"], row["source_id"])))
                    if (row["source"], row["source_id"]) in ambiguous:
                        record.update(manifest=None, skip="identity_conflict")
                    if watermark is None or row["synced_at"] > watermark or row["detail_synced_at"] > watermark or (
                        previous and previous["synced_at"] > watermark
                    ):
                        record.update(manifest=None, skip="sync_in_progress")
                    saved.write(encoded(record) + "\n")
                    counts[record["skip"] or "eligible"] += 1
                    if record["manifest"]:
                        manifest.write(encoded(record["manifest"]) + "\n")
                    if limit is not None and counts["eligible"] >= limit:
                        break
                saved.flush()
                manifest.flush()
                progress("running")
                if limit is not None and counts["eligible"] >= limit:
                    break
        summary = {"version": VERSION, "counts": dict(counts),
                   "eligible_limit": limit,
                   "snapshot_sha256": file_digest(directory / "snapshot.jsonl.gz"),
                   "manifest_sha256": file_digest(directory / "manifest.jsonl")}
        atomic_json(directory / "summary.json", summary)
        progress("complete")
        return summary
    except BaseException:
        progress("failed")
        raise
    finally:
        connection.rollback()


def read_snapshot(directory):
    directory = Path(directory)
    summary = json.loads((directory / "summary.json").read_text(encoding="utf-8"))
    for filename, key in (("snapshot.jsonl.gz", "snapshot_sha256"), ("manifest.jsonl", "manifest_sha256")):
        if file_digest(directory / filename) != summary[key]:
            raise ValueError("동결 입력 해시 불일치")
    records = {}
    with gzip.open(directory / "snapshot.jsonl.gz", "rt", encoding="utf-8") as stream:
        header = json.loads(next(stream))
        if header.get("version") != VERSION:
            raise ValueError("지원하지 않는 동결 입력")
        for line in stream:
            record = json.loads(line)
            if record["id"] in records or source_digest(record["source"]) != record["source_sha256"] or (
                digest(record["previous_analysis"]) != record["previous_analysis_sha256"]
            ):
                raise ValueError("동결 행 무결성 불일치")
            # 원문/이전 label의 전체 사본은 gzip에 그대로 보존한다. 처리 중에는 검증에
            # 필요한 해시·입력·식별자만 유지해 공고 전체 원문이 메모리에 쌓이지 않게 한다.
            records[record["id"]] = {
                key: record[key] for key in ("id", "source_sha256", "previous_analysis_sha256", "local_id", "manifest", "skip")
            }
            records[record["id"]]["source"] = {key: record["source"][key] for key in ("source", "source_id", "url")}
    return records


def check_binding(records, manifest, binding, model):
    """실행 시작 때 기록한 입력 해시가 동결 입력 전체와 같은지 확인한다."""
    manifest = Path(manifest)
    expected = {
        "schema_version": "posting-serving-run.v1",
        "manifest_sha256": file_digest(manifest),
        "extract_module": "extract_v4", "model": model, "prompt_version": PROMPT,
        "postprocess_version": POSTPROCESS,
    }
    if json.loads(Path(binding).read_text(encoding="utf-8")) != expected:
        raise ValueError("추론 실행과 동결 입력 바인딩 불일치")
    actual = {}
    for item in analysis._lines(manifest):
        if item["id"] in actual:
            raise ValueError("동결 manifest 공고 번호 중복")
        actual[item["id"]] = item
    frozen = {pid: record["manifest"] for pid, record in records.items() if record["manifest"]}
    if actual != frozen:
        raise ValueError("실행 manifest와 동결 원문 입력 불일치")


def load_producer(directory):
    """명시한 신뢰된 코드 묶음만 로드한다. GPU·모델 초기화는 하지 않는다."""
    directory = Path(directory).resolve(strict=True)
    names = ("extract_v3", "extract_v32", "extract_v33", "extract_v34", "extract_v35",
             "evidence_alignment", "extract_v4", "run_teacher")
    for name in names:
        expected = directory / (name + ".py")
        if not expected.is_file():
            raise ValueError("생산자 코드 묶음 누락")
        loaded = sys.modules.get(name)
        if loaded is not None and Path(loaded.__file__).resolve() != expected:
            raise ValueError("다른 위치의 생산자 모듈이 이미 로드됨")
    before = list(sys.path)
    try:
        sys.path.insert(0, str(directory))
        for name in names:
            importlib.import_module(name)
        ext = importlib.import_module("extract_v4")
        runner = importlib.import_module("run_teacher")
    finally:
        sys.path[:] = before
    if ext.PROMPT_VERSION != PROMPT or ext.POSTPROCESS_VERSION != POSTPROCESS:
        raise ValueError("신뢰된 생산자 버전 불일치")
    return ext, runner


def validated_rows(records, labels, run, model, *, manifest, binding, producer_directory):
    """동결 입력과 실제 원출력을 재생한 label만 기존 SQL 수입기로 다시 검사한다."""
    check_binding(records, manifest, binding, model)
    ext, runner = load_producer(producer_directory)
    selected, rejected = {}, Counter()
    for row in analysis._lines(labels):
        record = records.get(int(row["id"]))
        if not record or not record["manifest"]:
            raise ValueError("동결 대상 밖의 모델 결과")
        if row.get("status") != "ok":
            rejected["model_failed"] += 1
            continue
        if row.get("model") != model or row.get("prompt_version") != PROMPT or (
            row.get("postprocess_version") != POSTPROCESS or row.get("finish_reason") != "stop"
        ):
            raise ValueError("모델/프롬프트/후처리 버전 불일치")
        raw = row.get("model_raw")
        if not isinstance(raw, str) or hashlib.sha256(raw.encode("utf-8")).hexdigest() != row.get("model_raw_sha256"):
            raise ValueError("실제 모델 원출력 해시 불일치")
        replayed = runner.checked_record({**row, "raw": raw}, ext, record["manifest"])
        provenance = ("label", "raw", "stats", "known_ratio", "model_raw", "model_raw_sha256", "raw_kind",
                      "composition_version", "evidence_repairs", "classification_repairs")
        if replayed.get("status") != "ok" or any(replayed.get(key) != row.get(key) for key in provenance):
            rejected["replay_mismatch"] += 1
            continue
        try:
            validate_label(row.get("label"))
            if row["label"]["schema_version"] != "posting-extract.v4" or not row["label"]["jobs"]:
                raise ValueError("v4 결과 필요")
            require_valid(row["label"], record["manifest"]["text"])
        except (ValueError, TypeError, KeyError):
            rejected["validation_failed"] += 1
            continue
        # 전체 원출력과 보정 이력은 입력 JSONL에 그대로 보존한다. 재생 검사를 마친
        # 뒤에는 SQL 수입에 쓰는 필드만 유지해 raw/model_raw 사본이 전체 건수만큼 쌓이지 않게 한다.
        selected[row["id"]] = {key: row.get(key) for key in (
            "id", "status", "model", "prompt_version", "postprocess_version", "label", "stats", "created_at",
        )}
    with tempfile.TemporaryDirectory(prefix="posting-analysis-rollout-") as temp, closing(sqlite3.connect(":memory:")) as con:
        con.row_factory = sqlite3.Row
        con.execute("CREATE TABLE postings(id INTEGER PRIMARY KEY,source TEXT,url TEXT)")
        for pid in selected:
            source = records[pid]["source"]
            con.execute("INSERT INTO postings VALUES(?,?,?)", (pid, source["source"], source["url"]))
        manifest_path, label_path = Path(temp) / "manifest.jsonl", Path(temp) / "labels.jsonl"
        manifest_path.write_text("".join(encoded(records[pid]["manifest"]) + "\n" for pid in selected), encoding="utf-8")
        label_path.write_text("".join(encoded(row) + "\n" for row in selected.values()), encoding="utf-8")
        analysis.import_file(con, label_path, manifest_path, run, log=lambda *_: None)
        rows = [dict(row) for row in con.execute("SELECT * FROM posting_analysis WHERE status='ok'")]
        rejected["import_failed"] += len(selected) - len(rows)
    return rows, dict(rejected)


def conflict_reason(record, current_source, current_analysis, local):
    if current_source is None or source_digest(current_source) != record["source_sha256"]:
        return "source_changed"
    if local is None or source_digest(local) != record["source_sha256"]:
        return "local_source_changed"
    if digest(current_analysis) != record["previous_analysis_sha256"]:
        return "analysis_changed"
    return None


def same_result(current, candidate):
    # imported_at은 재실행마다 바뀌므로 동일 결과 판정에서는 제외한다.
    return bool(current) and all(current.get(key) == candidate.get(key) for key in ANALYSIS_COLUMNS if key != "imported_at")


def publish(connection, records, rows, local_db, apply=False, chunk_size=100):
    """각 묶음을 원문·이전 분석 CAS와 완료 watermark를 포함한 한 트랜잭션으로 반영한다."""
    if not 1 <= chunk_size <= 200:
        raise ValueError("묶음 크기는 1~200")
    if not apply:
        return _publish_rows(connection, records, rows, local_db, False, chunk_size)
    # 다른 표의 진행 중 동기화를 이번 완료 시각으로 공개하지 않도록 전체 반영을 직렬화한다.
    with publish_lock(connection):
        assert_publish_complete(connection)
        return _publish_rows(connection, records, rows, local_db, True, chunk_size)


def _publish_rows(connection, records, rows, local_db, apply, chunk_size):
    counts = Counter()
    started = time.monotonic()
    for offset in range(0, len(rows), chunk_size):
        chunk = rows[offset:offset + chunk_size]
        local = local_sources(local_db, [records[row["posting_id"]]["local_id"] for row in chunk])
        connection.begin()
        try:
            with connection.cursor() as cur:
                cur.execute("SELECT UTC_TIMESTAMP(6) AS stamp")
                stamp = cur.fetchone()["stamp"]
                written = 0
                for candidate in chunk:
                    record = records[candidate["posting_id"]]
                    suffix = " FOR UPDATE" if apply else ""
                    cur.execute(SOURCE_SQL + "WHERE p.id=%s" + suffix, (candidate["posting_id"],))
                    current = cur.fetchone()
                    cur.execute("SELECT * FROM collector_posting_analysis WHERE posting_id=%s" + suffix,
                                (candidate["posting_id"],))
                    previous = cur.fetchone()
                    local_row = local.get((record["source"]["source"], record["source"]["source_id"]))
                    reason = conflict_reason(record, current, previous, local_row)
                    if reason == "analysis_changed" and same_result(previous, candidate):
                        counts["already_applied"] += 1
                        continue
                    if reason:
                        counts[reason] += 1
                        continue
                    if not apply:
                        counts["would_update"] += 1
                        continue
                    values = [candidate[key] for key in ANALYSIS_COLUMNS] + [stamp]
                    if previous is None:
                        columns = ",".join(ANALYSIS_COLUMNS) + ",synced_at"
                        cur.execute(f"INSERT INTO collector_posting_analysis ({columns}) VALUES ({','.join(['%s'] * len(values))})", values)
                    else:
                        assignment = ",".join(key + "=%s" for key in ANALYSIS_COLUMNS[1:]) + ",synced_at=%s"
                        cur.execute(f"UPDATE collector_posting_analysis SET {assignment} WHERE posting_id=%s", values[1:] + values[:1])
                    written += 1
                if written:
                    cur.execute("INSERT INTO collector_publish(published_at,host,upserted,deleted,seconds) VALUES (%s,%s,%s,%s,%s)",
                                (stamp, socket.gethostname(), written, 0, round(time.monotonic() - started, 3)))
            if apply:
                connection.commit()
                counts["updated"] += written
            else:
                connection.rollback()
        except Exception:
            connection.rollback()
            raise
    return {"apply": apply, "counts": dict(counts), "deleted": 0, "original_writes": 0}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    freeze = sub.add_parser("snapshot")
    freeze.add_argument("--directory", type=Path, required=True)
    freeze.add_argument("--local-db", type=Path, default=DB_PATH)
    freeze.add_argument("--limit", type=int, help="초기 검증용 최대 추론 대상 수. 생략하면 전체")
    put = sub.add_parser("publish")
    put.add_argument("--directory", type=Path, required=True)
    put.add_argument("--local-db", type=Path, default=DB_PATH)
    put.add_argument("--labels", type=Path, required=True)
    put.add_argument("--run", required=True)
    put.add_argument("--model", required=True)
    put.add_argument("--binding", type=Path, required=True, help="GPU 실행 시작 때 생성한 run_binding.json")
    put.add_argument("--producer-directory", type=Path, required=True, help="동일 버전의 신뢰된 추출 코드 묶음")
    put.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    with closing(central_analysis._connect()) as connection:
        if args.command == "snapshot":
            result = snapshot(connection, args.local_db, args.directory, args.limit)
        else:
            records = read_snapshot(args.directory)
            rows, rejected = validated_rows(
                records, args.labels, args.run, args.model, manifest=args.directory / "manifest.jsonl",
                binding=args.binding, producer_directory=args.producer_directory,
            )
            result = publish(connection, records, rows, args.local_db, args.apply)
            result["validation"] = {"eligible": len(rows), "rejected_attempts": rejected}
    print(encoded(result))


if __name__ == "__main__":
    main()
