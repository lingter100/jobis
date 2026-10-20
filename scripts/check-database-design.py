"""SQLite 실제 제약 회귀 + MySQL DDL 구조 검사. MySQL 실행 검증은 별도다."""
from pathlib import Path
import json
import re
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "docs/database"
STAMP = "2026-10-20T00:00:00Z"


class JournalRegression(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript((DB / "desktop-schema.sql").read_text(encoding="utf-8"))
        self.run_row("run-a", 1, "RUNNING")
        self.run_row("run-b", 2, "COMPLETED")
        self.db.execute(
            "INSERT INTO local_approval VALUES (?,?,?,?,?,?,?,?,?,?)",
            ("approval-a", 1, "run-a", "payload-a", "a"*64, "boot-a",
             STAMP, None, None, STAMP),
        )

    def tearDown(self):
        self.db.close()

    def run_row(self, key, owner, status):
        self.db.execute("INSERT INTO local_run VALUES (?,?,?,?,?,?,?,?,?)",
                        (key, owner, "device-a", "boot-a", 1, status, None, STAMP, STAMP))

    def intent(self, key="intent-a", approval="approval-a", owner=1, run="run-a", server="server-a"):
        self.db.execute("INSERT INTO local_submit_intent VALUES (?,?,?,?,?,?,?,?,?)",
                        (key, owner, run, approval, server, None, "INTENT_RECORDED", STAMP, STAMP))

    def test_all_text_primary_keys_not_null(self):
        for (table,) in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'"):
            for col in self.db.execute(f"PRAGMA table_info({table})"):
                if col[5]:
                    self.assertEqual(col[3], 1, f"{table}.{col[1]}")

    def test_null_primary_key_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.run_row(None, 1, "COMPLETED")

    def test_cross_account_active_run_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.run_row("run-c", 2, "RUNNING")

    def test_unresolved_run_blocks_new_execution(self):
        self.db.execute("UPDATE local_run SET status='NEEDS_CHECK' WHERE run_id='run-a'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.run_row("run-c", 1, "RUNNING")

    def test_completed_run_releases_local_mutex(self):
        self.db.execute("UPDATE local_run SET status='COMPLETED' WHERE run_id='run-a'")
        self.run_row("run-c", 2, "RUNNING")

    def test_same_approval_cannot_create_two_intents(self):
        self.intent()
        with self.assertRaises(sqlite3.IntegrityError):
            self.intent(key="intent-b", server="server-b")

    def test_foreign_owner_cannot_attach_approval(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.intent(owner=2, run="run-b")

    def test_server_submission_cannot_duplicate(self):
        self.intent()
        self.db.execute("INSERT INTO local_approval SELECT 'approval-b', member_id, run_id,"
                        "payload_id,content_hash,boot_session_id,expires_at,invalidated_at,used_at,created_at "
                        "FROM local_approval WHERE approval_id='approval-a'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.intent(key="intent-b", approval="approval-b")

    def test_event_replay_rejected(self):
        values = ("event-a", 1, "run-a", 1, 1, "NEEDS_CHECK", None, None, STAMP)
        self.db.execute("INSERT INTO pending_run_event VALUES (?,?,?,?,?,?,?,?,?)", values)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO pending_run_event VALUES (?,?,?,?,?,?,?,?,?)",
                            ("event-b", *values[1:]))

    def test_wrong_owner_file_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO temporary_file VALUES (?,?,?,?,?,?,?,?,?)",
                            ("file-a", 2, "run-a", "file-a.bin", "b"*64, "EVIDENCE", 1, STAMP, STAMP))

    def test_unencrypted_evidence_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO temporary_file VALUES (?,?,?,?,?,?,?,?,?)",
                            ("file-a", 1, "run-a", "file-a.bin", "b"*64, "EVIDENCE", 0, STAMP, STAMP))

    def test_referenced_run_cannot_be_deleted(self):
        self.intent()
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM local_run WHERE run_id='run-a'")


def central_structure():
    """현재 DDL 표기만 검사한다. SQL 엔진의 구문·동작 검사는 아니다."""
    tables = {}
    counts = {}
    deferred = []
    for filename in ("server-schema.sql", "personal-schema.sql", "execution-schema.sql"):
        source = (DB / filename).read_text(encoding="utf-8")
        blocks = re.findall(r"CREATE TABLE (\w+) \((.*?)\n\) ENGINE", source, re.S)
        counts[filename] = len(blocks)
        for name, body in blocks:
            assert name not in tables, f"duplicate table: {name}"
            cols = dict(re.findall(r"^\s+(\w+)\s+((?:BIGINT|SMALLINT|INT|BOOLEAN|CHAR|VARCHAR|TEXT|MEDIUMTEXT|DATETIME|DATE|JSON|DECIMAL|VARBINARY)(?:\([\d, ]+\))?)", body, re.M))
            tables[name] = (body, cols, filename)
        deferred.extend(re.findall(r"ALTER TABLE (\w+)\s+(.*?);", source, re.S))
    # 생성 순환을 피하려고 뒤에서 추가한 FK도 같은 검사에 포함한다.
    for name, alteration in deferred:
        assert name in tables, name
        body, cols, filename = tables[name]
        tables[name] = (body + "\n" + alteration, cols, filename)
    checks = 0
    for name, (body, cols, filename) in tables.items():
        assert "PRIMARY KEY" in body, name
        if filename != "server-schema.sql":
            assert cols.get("member_id") == "BIGINT", name
        for child, parent, target in re.findall(r"FOREIGN KEY \(([^)]+)\)\s+REFERENCES (\w+) \(([^)]+)\)", body):
            cc, pp = [x.strip() for x in child.split(",")], [x.strip() for x in target.split(",")]
            assert parent in tables and len(cc) == len(pp), (name, parent)
            for c, p in zip(cc, pp):
                assert c in cols and p in tables[parent][1], (name, c, parent, p)
                assert cols[c] == tables[parent][1][p], (name, c, parent, p, "type")
            if filename != "server-schema.sql" and parent != "member":
                assert cc[0] == pp[0] == "member_id", (name, parent, "owner")
            checks += 1
    assert "applicant_stat_contribution" not in tables
    for name in ("job_posting", "training"):
        assert tables[name][1]["source_posting_key"] == "VARBINARY(1500)", name
    assert "UNIQUE (approval_id)" in tables["submission_record"][0]
    assert "FOREIGN KEY (member_id, application_id, run_id, device_id, payload_id, approval_id)" in tables["submission_record"][0]
    assert tables["experience"][1]["result"] == "TEXT"
    assert "source_file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin," in tables["experience"][0]
    return {"tables": counts, "foreign_keys_checked": checks, "mysql_runtime": "NOT_RUN"}


if __name__ == "__main__":
    structure = central_structure()
    result = unittest.TextTestRunner(verbosity=2).run(
        unittest.defaultTestLoader.loadTestsFromTestCase(JournalRegression))
    print(json.dumps({"central_structure": structure, "sqlite_version": sqlite3.sqlite_version,
                      "sqlite_tests": result.testsRun, "passed": result.wasSuccessful()}, indent=2))
    raise SystemExit(0 if result.wasSuccessful() else 1)
