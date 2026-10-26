"""Linux 실행기의 컨테이너 실패·겹침·읽기 전용 조회 동작을 검증한다."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


@unittest.skipUnless(os.name == "posix", "배포 Linux에서 실행")
class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        release = self.root / "state/dev/releases" / ("a" * 40)
        release.mkdir(parents=True)
        (release / "release.env").write_text("APP_ENV=dev\nAI_IMAGE=sha256:" + "f" * 64 + "\n")
        (self.root / "state/dev/current").symlink_to(release)
        (self.root / "env").mkdir()
        (self.root / "env/dev-collector.env").write_text("COLLECTOR_PUBLISH=1\n")
        self.bin = self.root / "bin"
        self.bin.mkdir()
        docker = self.bin / "docker"
        docker.write_text('''#!/usr/bin/env python3
import json,os,pathlib,sys
args=sys.argv[1:]
with open(os.environ['CALLS'],'a') as f:f.write(json.dumps(args)+'\\n')
if args[0]=='run':
 if os.environ.get('COLLISION')=='1':sys.exit(125)
 pathlib.Path(args[args.index('--cidfile')+1]).write_text('d'*64)
 sys.exit(int(os.environ.get('RUN_EXIT','0')))
''')
        docker.chmod(0o755)
        self.env = {**os.environ, "PATH": str(self.bin) + os.pathsep + os.environ["PATH"],
                    "JOBIS_STATE_ROOT": str(self.root / "state"), "JOBIS_ENV_ROOT": str(self.root / "env"),
                    "CALLS": str(self.root / "calls.jsonl")}

    def launch(self, action="run", **extra):
        result = subprocess.run(["bash", str(Path(__file__).with_name("run-collector.sh")), action],
                                env={**self.env, **extra}, text=True, capture_output=True)
        path = self.root / "calls.jsonl"
        calls = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
        return result, calls

    def test_child_failure_is_not_reported_as_success(self):
        result, calls = self.launch(RUN_EXIT="7")
        self.assertEqual(result.returncode, 7)
        self.assertIn(["stop", "--time", "20", "d" * 64], calls)

    def test_name_collision_never_stops_existing_container(self):
        result, calls = self.launch(COLLISION="1")
        self.assertEqual(result.returncode, 125)
        self.assertFalse(any(row[0] == "stop" for row in calls))

    def test_worker_forces_dev_no_publish_and_status_mount_is_readonly(self):
        result, calls = self.launch("status")
        self.assertEqual(result.returncode, 0)
        run = next(row for row in calls if row[0] == "run")
        self.assertIn("JOBIS_COLLECTOR_ENV=dev", run)
        self.assertIn("COLLECTOR_PUBLISH=0", run)
        self.assertIn("type=volume,src=jobis-dev_ai-data,dst=/app/data,readonly", run)
        self.assertNotIn("--name", run)

    def test_inspection_is_readonly_and_retry_uses_same_guarded_worker(self):
        _, calls = self.launch("inspect")
        run = next(row for row in calls if row[0] == "run")
        self.assertIn("type=volume,src=jobis-dev_ai-data,dst=/app/data,readonly", run)
        result, calls = self.launch("retry-details")
        self.assertEqual(result.returncode, 0)
        run = [row for row in calls if row[0] == "run"][-1]
        self.assertIn("--name", run)
        self.assertIn("TZ=Asia/Seoul", run)
        self.assertEqual(run[-1], "retry-details")


if __name__ == "__main__":
    unittest.main()
