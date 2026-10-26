"""실제 SQLite 잠금·백업·실패 이력·신선도 회귀. 네트워크/모델 실행 없음."""
from datetime import datetime, timedelta, timezone
from contextlib import closing
import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("collector_runtime", Path(__file__).with_name("collector_runtime.py"))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.data = Path(self.tmp.name)
        with closing(sqlite3.connect(self.data / "jobs.db")) as con:
            con.execute("CREATE TABLE postings(id INTEGER PRIMARY KEY, title TEXT)")
            con.execute("INSERT INTO postings VALUES(1, '시험 공고')")
            con.commit()
        self.directory = self.data / "collector_operations"

    def good(self, *_):
        return {"completed": True, "sources": [{"source": "rallit", "status": "ok"}],
                "fresh_postings": 1, "details": {"targets": 1, "ok": 1}}

    def run_fake(self, backend=None):
        return runtime.execute(self.data, ["rallit"], 10, "rallit", "a" * 40, backend or self.good)

    def test_enable_preserves_database_and_verified_backup(self):
        result = runtime.enable(self.data)
        with closing(sqlite3.connect(result["backup"])) as backup:
            self.assertEqual(backup.execute("SELECT * FROM postings").fetchall(), [(1, "시험 공고")])
        self.assertTrue(runtime.enable(self.data)["already_enabled"])
        self.assertEqual(len(list((self.directory / "backups").glob("*.db"))), 1)

    def test_other_owner_is_not_overwritten(self):
        runtime.write_json(self.directory / "owner.json", {"owner": "other"})
        with self.assertRaises(ValueError):
            runtime.enable(self.data)
        self.assertEqual(runtime.read_json(self.directory / "owner.json")["owner"], "other")

    def test_empty_seed_cannot_enable(self):
        with closing(sqlite3.connect(self.data / "jobs.db")) as con:
            con.execute("DELETE FROM postings")
            con.commit()
        with self.assertRaises(ValueError):
            runtime.enable(self.data)
        self.assertFalse((self.directory / "owner.json").exists())

    def test_lock_rejects_second_writer_and_releases_after_error(self):
        with self.assertRaises(RuntimeError):
            with runtime.operation_lock(self.directory):
                with self.assertRaises(sqlite3.OperationalError):
                    with runtime.operation_lock(self.directory):
                        self.fail("second writer admitted")
                raise RuntimeError("stopped")
        with runtime.operation_lock(self.directory):
            pass

    def test_run_requires_explicit_enable(self):
        with self.assertRaises(FileNotFoundError):
            self.run_fake()

    def test_success_has_utc_time_and_run_receipt(self):
        runtime.enable(self.data)
        report = self.run_fake()
        self.assertEqual(report["outcome"], "ok")
        self.assertTrue(datetime.fromisoformat(report["last_success_at"]).tzinfo)
        self.assertTrue(runtime.status(self.data)["healthy"])
        self.assertEqual(runtime.read_json(self.directory / "runs" / (report["run_id"] + ".json")), report)

    def test_failed_attempt_does_not_refresh_previous_success(self):
        runtime.enable(self.data)
        previous = self.run_fake()
        def fail(*_):
            raise TimeoutError("untrusted URL with credential")
        report = self.run_fake(fail)
        self.assertEqual(report["outcome"], "failed")
        self.assertEqual(report["last_success_at"], previous["last_success_at"])
        self.assertEqual(report["fatal"], "TimeoutError")
        self.assertNotIn("credential", str(report))
        self.assertFalse(runtime.status(self.data)["healthy"])

    def test_partial_source_success_remains_degraded(self):
        runtime.enable(self.data)
        def partial(*args):
            report = self.good()
            report["sources"].append({"source": "alio", "status": "failed"})
            return report
        report = self.run_fake(partial)
        self.assertEqual(report["outcome"], "degraded")
        self.assertIsNone(report["last_success_at"])
        self.assertIsNotNone(report["last_data_at"])
        self.assertFalse(runtime.status(self.data)["healthy"])

    def test_skipped_key_zero_results_health_errors_and_unfinished_details(self):
        cases = [
            {"sources": [{"source": "work24_api", "status": "skipped"}]},
            {"fresh_postings": 0}, {"source_health_errors": 1},
            {"details": {"targets": 2, "ok": 1}}, {"details": {"targets": 1, "error": 1}},
            {"details": {"targets": 1, "empty": 1}},
        ]
        for change in cases:
            with self.subTest(change=change):
                self.assertNotEqual(runtime.classify({**self.good(), **change}), "ok")

    def test_old_success_and_dead_running_attempt_are_unhealthy(self):
        runtime.enable(self.data)
        report = self.run_fake()
        now = datetime.fromisoformat(report["finished_at"])
        self.assertFalse(runtime.status(self.data, now=now + timedelta(hours=13))["healthy"])
        report["outcome"] = "running"
        runtime.write_json(self.directory / "status.json", report)
        self.assertTrue(runtime.status(self.data, now=now + timedelta(minutes=5))["healthy"])
        self.assertFalse(runtime.status(self.data, now=now + timedelta(hours=3))["healthy"])

    def test_unknown_or_duplicate_sources_are_rejected(self):
        for value in ("", "rallit,rallit", "new-parser", "rallit;echo invalid"):
            with self.assertRaises(ValueError):
                runtime.parse_sources(value)

    def test_one_source_smoke_is_not_all_source_health(self):
        runtime.enable(self.data)
        self.run_fake()
        report = runtime.status(self.data, expected_sources=["rallit", "groups"])
        self.assertFalse(report["healthy"])
        self.assertEqual(report["reason"], "unverified_source_scope")

    def test_production_or_publish_enabled_is_rejected(self):
        for env in ({"JOBIS_COLLECTOR_ENV": "prod", "COLLECTOR_PUBLISH": "0"},
                    {"JOBIS_COLLECTOR_ENV": "dev", "COLLECTOR_PUBLISH": "1"}):
            with patch.dict(runtime.os.environ, env, clear=True), self.assertRaises(ValueError):
                runtime.main(["run"])


if __name__ == "__main__":
    unittest.main()
