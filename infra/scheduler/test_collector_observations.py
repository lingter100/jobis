"""원인별 출처 상태와 미설정 출처의 정상 오분류 방지."""
from contextlib import closing
import importlib.util
import json
from pathlib import Path
import sqlite3
import unittest

spec = importlib.util.spec_from_file_location("collector_runtime", Path(__file__).with_name("collector_runtime.py"))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class ObservationTests(unittest.TestCase):
    def connect(self):
        con = sqlite3.connect(":memory:")
        con.executescript("CREATE TABLE source_health(source TEXT, last_run TEXT, fetched INTEGER, ok INTEGER, error TEXT); CREATE TABLE watch_targets(platform TEXT, host TEXT);")
        return con

    def test_source_classification_does_not_expose_raw_errors(self):
        with closing(self.connect()) as con:
            rows = [
                ("group:fss", 0, "robots.txt 받기 실패: curl: No such file or directory: 'curl'"),
                ("group:krx", 0, "robots.txt 차단 User-agent * Disallow / private-token"),
                ("group:other", 0, "robots.txt 받기 실패: timeout"),
                ("rallit", 1, None), ("careerlink", 1, None),
            ]
            con.executemany("INSERT INTO source_health VALUES(?,'2026-10-26T11:00:00',0,?,?)", rows)
            con.commit()
            report = runtime.source_observations(con, ["groups", "rallit", "careerlink", "applyin"])
            states = {row["source"]: row["state"] for row in report}
            self.assertEqual(states, {"group:fss": "dependency_missing", "group:krx": "policy_blocked", "group:other": "transport_error", "rallit": "zero_results", "careerlink": "unconfigured", "applyin": "unconfigured"})
            self.assertNotIn("private-token", json.dumps(report))
            con.execute("INSERT INTO watch_targets VALUES('careerlink','example.invalid')")
            con.commit()
            self.assertEqual(runtime.source_observations(con, ["careerlink"])[0]["state"], "zero_results")
            self.assertEqual(runtime.source_observations(con, ["groups"], "2026-10-26T12:00:00"), [])

    def test_unconfigured_scope_cannot_be_healthy(self):
        report = {"completed": True, "fresh_postings": 1, "sources": [{"status": "ok"}],
                  "source_observations": [{"state": "unconfigured"}]}
        self.assertEqual(runtime.classify(report), "degraded")


if __name__ == "__main__":
    unittest.main()
