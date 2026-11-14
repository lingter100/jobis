"""운영자 자격 증명 파일의 강제 추가·이름 변경도 인덱스 검사로 차단한다."""

import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
BASH = shutil.which("bash")
if os.name == "nt":
    BASH = str(Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Git/bin/bash.exe")


class SecretFilesTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git("init", "-q")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.repo, capture_output=True, check=True)

    def check(self):
        return subprocess.run(
            [BASH, str(ROOT / "scripts/check-secret-files.sh")],
            cwd=self.repo, capture_output=True,
        )

    def test_forced_credential_addition_is_rejected_without_value_output(self):
        filenames = [
            "docs/jenkins-admin.json", "jenkins-admin.clixml",
            "jenkins-admin.pending.clixml", "gitlab-ci-token.json", "gitlab-status-token.json",
            "한글 경로/jenkins-admin.json", "directory with spaces/gitlab-ci-token.json",
        ]
        if os.name != "nt":
            filenames.extend(['quoted"directory/jenkins-admin.json', "line\nbreak/jenkins-admin.json"])
        for filename in filenames:
            with self.subTest(filename=filename):
                path = self.repo / filename
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("synthetic-private-value", encoding="utf-8")
                self.git("add", "-f", filename)
                result = self.check()
                self.assertEqual(1, result.returncode)
                self.assertNotIn(b"synthetic-private-value", result.stdout + result.stderr)
                self.git("rm", "--cached", "--", filename)

    def test_documentation_and_removed_secret_are_allowed(self):
        (self.repo / "setup.md").write_text("credentials remain outside Git", encoding="utf-8")
        self.git("add", "setup.md")
        secret = self.repo / "jenkins-admin.json"
        secret.write_text("synthetic-private-value", encoding="utf-8")
        self.git("add", "-f", secret.name)
        self.git("rm", "--cached", "--", secret.name)
        self.assertEqual(0, self.check().returncode)


if __name__ == "__main__":
    unittest.main()
