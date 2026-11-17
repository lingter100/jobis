import tempfile
import os
import subprocess
import sys
from pathlib import Path
import unittest
from verification_state import read, record


class VerificationStateTest(unittest.TestCase):
    def test_scheduling_coalesces_without_marking_revision_verified(self):
        with tempfile.TemporaryDirectory() as root:
            env = dict(os.environ, JOBIS_STATE_ROOT=root)
            def command(*args):
                return subprocess.check_output([sys.executable, str(Path(__file__).with_name("verification_state.py")), *args], env=env).decode().strip()
            command("record", "c" * 40)
            command("schedule", "a" * 40)
            command("schedule", "b" * 40)
            self.assertEqual("b" * 40, command("pending"))
            self.assertEqual("c" * 40, command("read"))

    def test_atomic_record_and_conservative_read(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / "state/develop.json"
            self.assertEqual("", read(path))
            record(path, "a" * 40)
            self.assertEqual("a" * 40, read(path))
            with self.assertRaises(ValueError):
                record(path, "invalid")
            self.assertEqual("a" * 40, read(path))
            path.write_text('{"schemaVersion":2,"revision":"' + "a" * 40 + '"}')
            self.assertEqual("", read(path))
            path.write_text("broken")
            self.assertEqual("", read(path))


if __name__ == "__main__":
    unittest.main()
