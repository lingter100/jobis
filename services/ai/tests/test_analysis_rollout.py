"""재분석 SQL 반영의 원문 보존·경합·실패 보호 경계. 실제 모델 품질 시험은 아니다."""

import copy
import gzip
import hashlib
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path

import pytest

from collector import analysis_rollout as rollout


def source(pid=1, **changes):
    return {"id": pid, "source": "test", "source_id": str(pid), "title": "개발 담당자 모집", "org": "예시 기업",
            "url": f"https://example.com/{pid}", "posted_date": None, "due_date": None, "raw": "{}",
            "html": "<h3>모집 안내</h3><p>개발 담당자를 모집합니다.</p>", "detail_status": "ok", **changes}


def candidate(pid=1):
    return {"posting_id": pid, "run": "test-run", "status": "ok", "model": "team-8b",
            "prompt_version": rollout.PROMPT, "postprocess_version": rollout.POSTPROCESS,
            "input_url": f"https://example.com/{pid}", "input_mode": "text", "label": "{}", "stats": None,
            "error": None, "analyzed_at": "2026-11-02T12:00:00", "imported_at": "2026-11-02T12:01:00"}


def label():
    def unknown():
        return {"value": None, "state": "unknown", "evidence_ids": []}
    job = {key: unknown() for key in ("name", "career_level", "employment_type", "location", "headcount",
                                     "salary", "work_hours", "severance")}
    job.update({key: [] for key in ("requirements", "preferred", "insurance", "benefits", "duties")})
    return {"schema_version": "posting-extract.v4", "title": unknown(), "company_name": unknown(),
            "company_type": unknown(), "application_url": unknown(), "jobs": [job],
            "start": {"raw": unknown(), "precision": "unknown"}, "end": {"raw": unknown(), "precision": "unknown"},
            "questions": {"status": "complete", "items": []}, "evidence": [], "issues": []}


def response(pid=1):
    raw = json.dumps(label(), ensure_ascii=False)
    ext, runner = rollout.load_producer(producer_directory())
    record = {"id": pid, "model": "team-8b", "prompt_version": rollout.PROMPT,
              "postprocess_version": rollout.POSTPROCESS, "finish_reason": "stop", "raw": raw,
              "created_at": "2026-11-02T12:00:00"}
    result = runner.checked_record(record, ext, rollout.manifest_item(source(pid))[0])
    assert result["status"] == "ok", result.get("error")
    return result


def producer_directory():
    return Path(__file__).parents[1] / "notebooks/posting_extract"


def validation_arguments(tmp_path, records):
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text("".join(rollout.encoded(record["manifest"]) + "\n" for record in records.values()
                                if record["manifest"]), encoding="utf-8")
    binding = tmp_path / "run_binding.json"
    binding.write_text(json.dumps({
        "schema_version": "posting-serving-run.v1", "manifest_sha256": hashlib.sha256(manifest.read_bytes()).hexdigest(),
        "extract_module": "extract_v4", "model": "team-8b", "prompt_version": rollout.PROMPT,
        "postprocess_version": rollout.POSTPROCESS,
    }), encoding="utf-8")
    return {"manifest": manifest, "binding": binding, "producer_directory": producer_directory()}


class Database:
    def __init__(self, rows, analyses=None, fail_watermark=False):
        self.sources = {row["id"]: row for row in rows}
        self.analyses = analyses or {}
        self.queries, self.events = [], []
        self.commits = self.rollbacks = 0
        self.fail_watermark = fail_watermark

    def begin(self):
        self.before = copy.deepcopy((self.analyses, self.events))

    def cursor(self):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def execute(self, sql, params=None):
        self.queries.append((sql, params))
        if sql.startswith("SELECT UTC_TIMESTAMP"):
            self.result = {"stamp": "2026-11-02 12:01:00.000000"}
        elif sql.startswith(rollout.SOURCE_SQL):
            self.result = self.sources.get(params[0])
        elif sql.startswith("SELECT * FROM collector_posting_analysis"):
            self.result = self.analyses.get(params[0])
        elif sql.startswith("INSERT INTO collector_posting_analysis"):
            self.analyses[params[0]] = dict(zip((*rollout.ANALYSIS_COLUMNS, "synced_at"), params))
        elif sql.startswith("UPDATE collector_posting_analysis"):
            self.analyses[params[-1]] = dict(zip((*rollout.ANALYSIS_COLUMNS[1:], "synced_at", "posting_id"), params))
        elif sql.startswith("INSERT INTO collector_publish"):
            if self.fail_watermark:
                raise RuntimeError("watermark write failed")
            self.events.append(params)
        else:
            raise AssertionError(sql)

    def fetchone(self):
        return copy.deepcopy(self.result)

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.analyses, self.events = copy.deepcopy(self.before)
        self.rollbacks += 1


@pytest.fixture
def publication(monkeypatch):
    rows = [source(1), source(2)]
    records = {row["id"]: rollout.freeze_record(row, None, row) for row in rows}
    monkeypatch.setattr(rollout, "local_sources", lambda path, ids=None: {(row["source"], row["source_id"]): row for row in rows})
    @contextmanager
    def lock(_):
        yield
    monkeypatch.setattr(rollout, "publish_lock", lock)
    monkeypatch.setattr(rollout, "assert_publish_complete", lambda _: None)
    return rows, records


def test_manifest_preserves_paragraphs_and_skips_image_and_long_text():
    item, skip = rollout.manifest_item(source())
    assert skip is None and "모집 안내\n개발 담당자를 모집합니다." in item["text"]
    assert rollout.manifest_item(source(html='<img src="https://example.com/posting.jpg">')) == (None, "image_only")
    assert rollout.manifest_item(source(html="<p>" + "가" * 12001 + "</p>")) == (None, "text_too_long")
    assert rollout.manifest_item(source(url=""))[1] == "missing_url"


def test_freeze_requires_same_source_even_if_local_id_differs():
    row = source()
    record = rollout.freeze_record(row, None, {**row, "id": 900})
    assert record["manifest"]["id"] == 1 and record["local_id"] == 900
    assert rollout.freeze_record(row, None, {**row, "raw": '{"updated":true}'})["skip"] == "local_source_mismatch"
    assert rollout.freeze_record(row, None, None)["manifest"] is None


def test_local_source_query_requires_a_bounded_key_or_id_batch(tmp_path):
    database = tmp_path / "jobs.db"
    with sqlite3.connect(database) as con:
        con.execute("CREATE TABLE postings(id INTEGER PRIMARY KEY,source TEXT,source_id TEXT,raw TEXT, UNIQUE(source,source_id))")
        con.execute("CREATE TABLE posting_details(posting_id INTEGER PRIMARY KEY,html TEXT,status TEXT)")
        con.executemany("INSERT INTO postings VALUES (?,?,?,?)", [(1, "test", "one", "{}"), (2, "test", "two", "{}")])
        con.executemany("INSERT INTO posting_details VALUES (?,?,?)", [(1, "first", "ok"), (2, "second", "ok")])
    assert set(rollout.local_sources(database, source_keys=[("test", "two")])) == {("test", "two")}
    assert set(rollout.local_sources(database, [1])) == {("test", "one")}
    assert rollout.local_sources(database, source_keys=[]) == {}
    with pytest.raises(ValueError, match="한 묶음"):
        rollout.local_sources(database)
    with pytest.raises(ValueError, match="최대 200"):
        rollout.local_sources(database, source_keys=[("test", "one")] * 201)


class SnapshotDatabase:
    def __init__(self, rows, fail_second=False):
        self.rows = rows
        self.fail_second = fail_second
        self.rollbacks = 0

    def cursor(self):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def execute(self, sql, params=None):
        if sql.startswith(("SET TRANSACTION", "START TRANSACTION")):
            return
        if sql.startswith("SELECT MAX(published_at)"):
            self.result = [{"watermark": "2026-11-02 00:00:00"}]
        elif sql.startswith(("SELECT MIN(source)", "SELECT * FROM collector_posting_analysis")):
            self.result = []
        elif sql.startswith(rollout.SOURCE_SQL):
            if self.fail_second and params[0] >= 200:
                raise RuntimeError("interrupted snapshot")
            self.result = [row for row in self.rows if row["id"] > params[0]][:200]
        else:
            raise AssertionError(sql)

    def fetchone(self):
        return self.result[0]

    def fetchall(self):
        return copy.deepcopy(self.result)

    def rollback(self):
        self.rollbacks += 1


@pytest.mark.parametrize("interrupted", [False, True])
def test_snapshot_reads_only_local_keys_for_each_chunk_and_writes_progress(tmp_path, monkeypatch, interrupted):
    rows = [source(pid, synced_at="2026-11-01 00:00:00", detail_synced_at="2026-11-01 00:00:00") for pid in range(1, 202)]
    chunks = []
    def bounded_local(_, row_ids=None, *, source_keys=None):
        assert row_ids is None and source_keys is not None and 0 < len(source_keys) <= 200
        chunks.append(len(source_keys))
        keys = set(source_keys)
        return {(row["source"], row["source_id"]): row for row in rows if (row["source"], row["source_id"]) in keys}
    monkeypatch.setattr(rollout, "local_sources", bounded_local)
    states = []
    real_atomic = rollout.atomic_json
    def observe(path, value):
        if path.name == "progress.json":
            if value["state"] != "complete":
                assert not (path.parent / "summary.json").exists()
            states.append((value["state"], value["processed"]))
        real_atomic(path, value)
    monkeypatch.setattr(rollout, "atomic_json", observe)
    directory = tmp_path / "snapshot"
    database = SnapshotDatabase(rows, fail_second=interrupted)
    if interrupted:
        with pytest.raises(RuntimeError, match="interrupted"):
            rollout.snapshot(database, "unused", directory)
        assert chunks == [200] and states[-1] == ("failed", 200)
        assert not (directory / "summary.json").exists()
    else:
        summary = rollout.snapshot(database, "unused", directory)
        assert chunks == [200, 1] and summary["counts"] == {"eligible": 201}
        assert states == [("running", 0), ("running", 200), ("running", 201), ("complete", 201)]
        compact = rollout.read_snapshot(directory)
        assert len(compact) == 201 and set(compact[1]["source"]) == {"source", "source_id", "url"}
        assert "previous_analysis" not in compact[1]
        with gzip.open(directory / "snapshot.jsonl.gz", "rt", encoding="utf-8") as stream:
            next(stream)
            frozen = json.loads(next(stream))
        assert frozen["source"]["html"] == rows[0]["html"] and frozen["source"]["raw"] == rows[0]["raw"]
        assert "previous_analysis" in frozen
    assert database.rollbacks == 1
    assert not (directory / "progress.json.tmp").exists()


def test_sql_is_dry_run_by_default_and_leaves_everything_unchanged(publication):
    rows, records = publication
    db = Database(rows)
    result = rollout.publish(db, records, [candidate()], "unused")
    assert result["counts"] == {"would_update": 1}
    assert not db.analyses and not db.events and db.commits == 0 and db.rollbacks == 1
    assert all(sql.startswith("SELECT") and "FOR UPDATE" not in sql for sql, _ in db.queries)


def test_success_and_watermark_are_atomic_and_replay_is_idempotent(publication):
    rows, records = publication
    db = Database(rows)
    original = copy.deepcopy(db.sources)
    result = rollout.publish(db, records, [candidate()], "unused", apply=True)
    assert result["counts"] == {"updated": 1}
    assert db.events[0][2:4] == (1, 0)
    assert db.analyses[1]["synced_at"] == db.events[0][0] and db.sources == original
    result = rollout.publish(db, records, [{**candidate(), "imported_at": "later"}], "unused", apply=True)
    assert result["counts"] == {"already_applied": 1, "updated": 0} and len(db.events) == 1


@pytest.mark.parametrize("kind", ["source", "analysis"])
def test_conflicting_changes_are_not_overwritten(publication, kind):
    rows, records = publication
    db = Database(copy.deepcopy(rows))
    if kind == "source":
        db.sources[1]["html"] += "new content"
    else:
        db.analyses[1] = {**candidate(), "run": "another-run"}
    before = copy.deepcopy(db.analyses)
    result = rollout.publish(db, records, [candidate()], "unused", apply=True)
    assert result["counts"][kind + "_changed"] == 1 and result["counts"]["updated"] == 0
    assert db.analyses == before and not db.events


def test_stale_source_blocks_even_an_already_applied_result(publication):
    rows, records = publication
    db = Database(copy.deepcopy(rows), {1: candidate()})
    db.sources[1]["html"] += " changed"
    result = rollout.publish(db, records, [candidate()], "unused", apply=True)
    assert result["counts"] == {"source_changed": 1, "updated": 0}


def test_watermark_failure_rolls_back_rows_in_same_transaction(publication):
    rows, records = publication
    db = Database(rows, fail_watermark=True)
    with pytest.raises(RuntimeError, match="watermark"):
        rollout.publish(db, records, [candidate(), candidate(2)], "unused", apply=True)
    assert db.analyses == {} and not db.events and db.commits == 0 and db.rollbacks == 1


def test_global_publish_lock_covers_all_chunks_after_completion_guard(publication, monkeypatch):
    rows, records = publication
    db = Database(rows)
    steps = []
    @contextmanager
    def lock(_):
        steps.append("lock")
        try:
            yield
        finally:
            steps.append("unlock")
    def guard(_):
        assert steps == ["lock"]
        steps.append("guard")
    original_begin, original_commit = db.begin, db.commit
    def begin():
        steps.append("begin")
        original_begin()
    def commit():
        steps.append("commit")
        original_commit()
    monkeypatch.setattr(rollout, "publish_lock", lock)
    monkeypatch.setattr(rollout, "assert_publish_complete", guard)
    monkeypatch.setattr(db, "begin", begin)
    monkeypatch.setattr(db, "commit", commit)
    result = rollout.publish(db, records, [candidate(), candidate(2)], "unused", apply=True, chunk_size=1)
    assert result["counts"] == {"updated": 2}
    assert steps == ["lock", "guard", "begin", "commit", "begin", "commit", "unlock"]


def test_incomplete_previous_publish_blocks_before_any_update(publication, monkeypatch):
    rows, records = publication
    db = Database(rows)
    def guard(_):
        raise RuntimeError("unfinished publish")
    monkeypatch.setattr(rollout, "assert_publish_complete", guard)
    with pytest.raises(RuntimeError, match="unfinished"):
        rollout.publish(db, records, [candidate()], "unused", apply=True)
    assert not db.queries and not db.analyses and not db.events and db.commits == 0


def test_failed_retry_never_replaces_valid_success_and_sql_import_is_used(tmp_path):
    row = source()
    records = {1: rollout.freeze_record(row, None, row)}
    path = tmp_path / "output.jsonl"
    path.write_text("\n".join(json.dumps(record) for record in [response(), {"id": 1, "status": "failed"}]), encoding="utf-8")
    rows, rejected = rollout.validated_rows(records, path, "run-1", "team-8b", **validation_arguments(tmp_path, records))
    assert len(rows) == 1 and rows[0]["status"] == "ok" and rows[0]["run"] == "run-1"
    assert rejected["model_failed"] == 1 and rejected["import_failed"] == 0


@pytest.mark.parametrize("change", [{"model": "wrong"}, {"prompt_version": "old"}, {"postprocess_version": "v4.4"},
                                    {"model_raw_sha256": "bad"}, {"id": 2}])
def test_untrusted_result_identity_and_provenance_fail_closed(tmp_path, change):
    row = source()
    records = {1: rollout.freeze_record(row, None, row)}
    path = tmp_path / "output.jsonl"
    path.write_text(json.dumps({**response(), **change}), encoding="utf-8")
    with pytest.raises(ValueError):
        rollout.validated_rows(records, path, "run-1", "team-8b", **validation_arguments(tmp_path, records))


def test_bad_label_is_excluded_before_publishing(tmp_path):
    row = source()
    records = {1: rollout.freeze_record(row, None, row)}
    path = tmp_path / "output.jsonl"
    path.write_text(json.dumps({**response(), "label": {}}), encoding="utf-8")
    rows, rejected = rollout.validated_rows(records, path, "run-1", "team-8b", **validation_arguments(tmp_path, records))
    assert not rows and rejected["replay_mismatch"] == 1


@pytest.mark.parametrize("change", [{"manifest_sha256": "0" * 64}, {"postprocess_version": "v4.4"}])
def test_stale_manifest_binding_fails_before_sql_import(tmp_path, change):
    row = source()
    records = {1: rollout.freeze_record(row, None, row)}
    path = tmp_path / "output.jsonl"
    path.write_text(json.dumps(response()), encoding="utf-8")
    arguments = validation_arguments(tmp_path, records)
    old = json.loads(arguments["binding"].read_text(encoding="utf-8"))
    old.update(change)
    arguments["binding"].write_text(json.dumps(old), encoding="utf-8")
    with pytest.raises(ValueError, match="바인딩"):
        rollout.validated_rows(records, path, "run-1", "team-8b", **arguments)


def test_matching_file_hash_cannot_bind_a_different_frozen_input(tmp_path):
    row = source()
    records = {1: rollout.freeze_record(row, None, row)}
    arguments = validation_arguments(tmp_path, records)
    records[1]["manifest"]["text"] += " 변경된 공고"
    with pytest.raises(ValueError, match="동결 원문"):
        rollout.check_binding(records, arguments["manifest"], arguments["binding"], "team-8b")


def test_schema_valid_label_not_derived_from_model_raw_is_rejected(tmp_path):
    row = source()
    records = {1: rollout.freeze_record(row, None, row)}
    forged = response()
    forged["label"]["questions"]["status"] = "partial"
    # 값 자체는 유효한 스키마지만 실제 원출력을 후처리한 결과와 다르다.
    rollout.validate_label(forged["label"])
    path = tmp_path / "output.jsonl"
    path.write_text(json.dumps(forged), encoding="utf-8")
    rows, rejected = rollout.validated_rows(records, path, "run-1", "team-8b", **validation_arguments(tmp_path, records))
    assert rows == [] and rejected["replay_mismatch"] == 1


def test_incomplete_trusted_producer_bundle_is_rejected(tmp_path):
    with pytest.raises(ValueError, match="코드 묶음 누락"):
        rollout.load_producer(tmp_path)


def test_snapshot_tampering_fails_before_db_work(tmp_path):
    snapshot = tmp_path / "snapshot.jsonl.gz"
    with gzip.open(snapshot, "wt", encoding="utf-8") as stream:
        stream.write(rollout.encoded({"version": rollout.VERSION}) + "\n")
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text("", encoding="utf-8")
    (tmp_path / "summary.json").write_text(json.dumps({
        "snapshot_sha256": hashlib.sha256(snapshot.read_bytes()).hexdigest(),
        "manifest_sha256": hashlib.sha256(manifest.read_bytes()).hexdigest(),
    }), encoding="utf-8")
    assert rollout.read_snapshot(tmp_path) == {}
    manifest.write_text("changed", encoding="utf-8")
    with pytest.raises(ValueError, match="해시"):
        rollout.read_snapshot(tmp_path)
