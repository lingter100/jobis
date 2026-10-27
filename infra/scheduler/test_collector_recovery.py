"""차단/미설정의 무음 성공, 무제한 재시도, 과거 실패 소실을 방지한다."""
from contextlib import closing
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("collector_runtime", Path(__file__).with_name("collector_runtime.py"))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.data = Path(self.tmp.name)
        self.directory = self.data / "collector_operations"
        with closing(self.connect()) as con:
            con.executescript("""
                CREATE TABLE postings(id INTEGER PRIMARY KEY, source TEXT, source_id TEXT, url TEXT, raw TEXT);
                CREATE TABLE posting_details(posting_id INTEGER PRIMARY KEY, status TEXT, html TEXT, error TEXT, fetched_at TEXT, version INTEGER);
                CREATE TABLE source_health(source TEXT, last_run TEXT, fetched INTEGER, ok INTEGER, error TEXT);
                CREATE TABLE watch_targets(platform TEXT, host TEXT);
                INSERT INTO postings VALUES(1,'recruiter','test','https://example.invalid/1','{}');
                INSERT INTO postings VALUES(2,'recruiter','test2','https://example.invalid/2','{}');
                INSERT INTO posting_details VALUES(1,'error',NULL,'Page crashed; private-token','2026-10-26T11:00:00',3);
                INSERT INTO posting_details VALUES(2,'empty','<p></p>',NULL,'2026-10-26T11:00:00',3);
            """)
        runtime.enable(self.data)
        runtime.write_json(self.directory / "status.json", {"outcome": "degraded", "last_success_at": None})

    def connect(self):
        return sqlite3.connect(self.data / "jobs.db")

    def succeed(self, con, row):
        con.execute("UPDATE posting_details SET status='ok',html='<p>내용</p>',error=NULL,fetched_at='2026-10-26T12:00:00' WHERE posting_id=?", (row[0],))
        con.commit()

    def retry(self, ids=(1, 2), processor=None):
        return runtime.retry_details(self.data, list(ids), "a" * 40, processor or self.succeed)

    def test_retry_preserves_before_and_does_not_promote_full_run(self):
        report = self.retry()
        self.assertEqual(report["outcome"], "ok")
        folder = self.directory / "retries" / report["attempt_id"]
        before = runtime.read_json(folder / "before.json")
        self.assertEqual([row["status"] for row in before], ["error", "empty"])
        self.assertIn("private-token", before[0]["error"])
        self.assertNotIn("private-token", json.dumps(report))
        self.assertNotIn("<p>", json.dumps(report))
        self.assertEqual(len(report["before_sha256"]), 64)
        self.assertEqual(runtime.read_json(self.directory / "status.json")["outcome"], "degraded")

    def test_repeated_empty_is_degraded_and_old_attempt_is_preserved(self):
        first = self.retry(processor=lambda *_: None)
        second = self.retry()
        self.assertEqual(first["outcome"], "degraded")
        self.assertNotEqual(first["attempt_id"], second["attempt_id"])
        self.assertEqual(runtime.read_json(self.directory / "retries" / first["attempt_id"] / "receipt.json"), first)

    def test_all_candidates_validated_before_any_network_call(self):
        for status in ("ok", "blocked", "pending"):
            with self.subTest(status=status), closing(self.connect()) as con:
                con.execute("UPDATE posting_details SET status=? WHERE posting_id=2", (status,))
                con.commit()
                called = []
                with self.assertRaises(ValueError):
                    self.retry(processor=lambda *args: called.append(args))
                self.assertEqual(called, [])
        with self.assertRaises(ValueError):
            self.retry((999,))
        self.assertFalse((self.directory / "retries").exists())

    def test_lock_prevents_retry_during_scheduled_or_api_collection(self):
        with runtime.operation_lock(self.directory), self.assertRaises(sqlite3.OperationalError):
            self.retry()

    def test_fatal_keeps_partial_progress_and_redacts_exception(self):
        def processor(con, row):
            if row[0] == 2:
                raise TimeoutError("secret source URL")
            self.succeed(con, row)
        report = self.retry(processor=processor)
        self.assertEqual(report["outcome"], "failed")
        self.assertEqual(report["fatal"], "TimeoutError")
        self.assertEqual(len(report["rows"]), 1)
        self.assertNotIn("secret", json.dumps(report))

    def test_retry_ids_are_explicit_positive_unique_and_bounded(self):
        for value in ("", "1,1", "-1", "0", "1;2", "１", "1, 2", ",".join(str(i) for i in range(1, 12))):
            with self.subTest(value=value), self.assertRaises(ValueError):
                runtime.parse_retry_ids(value)
        self.assertEqual(runtime.parse_retry_ids("1,2"), [1, 2])

    def test_operation_timeout_survives_producer_error_handler(self):
        def producer(*_):
            try:
                raise runtime.OperationStopped("시간 제한")
            except Exception:
                self.fail("운영 중단이 일반 수집 오류로 삼켜짐")
        report = self.retry(processor=producer)
        self.assertEqual(report["outcome"], "failed")
        self.assertEqual(report["fatal"], "OperationStopped")



if __name__ == "__main__":
    unittest.main()
