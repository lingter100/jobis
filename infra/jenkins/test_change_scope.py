"""누적 변경·이름 변경·실패한 기준에서 검사가 누락되지 않는지 실제 Git으로 확인한다."""

import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest


SPEC = importlib.util.spec_from_file_location("change_scope", Path(__file__).with_name("change_scope.py"))
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class ChangeScopeTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        self.base = self.commit("services/api/source.java", "baseline")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, path, text):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        self.git("add", "--", path)
        self.git("commit", "-qm", "fixture")
        return self.git("rev-parse", "HEAD")

    def scope(self, revision, base=None, branch="develop"):
        return MODULE.change_scope(self.base if base is None else base, revision, branch, self.repo)

    def test_only_documentation_skips_development(self):
        revision = self.commit("docs/한글 기록.md", "note")
        self.assertEqual("skip", self.scope(revision))
        self.assertEqual("run", self.scope(revision, branch="master"))

    def test_root_documentation_and_deleted_documentation(self):
        revision = self.commit("README.md", "note")
        self.assertEqual("skip", self.scope(revision))
        self.git("rm", "README.md")
        self.git("commit", "-qm", "delete")
        self.assertEqual("skip", self.scope(self.git("rev-parse", "HEAD"), base=revision))

    def test_pending_code_before_latest_documentation_is_not_skipped(self):
        code = self.commit("services/api/source.java", "unverified code")
        revision = self.commit("docs/next.md", "note")
        self.assertEqual("skip", self.scope(revision, base=code))
        self.assertEqual("run", self.scope(revision))

    def test_code_and_unknown_paths_run(self):
        for path in ("apps/web/src/page.tsx", "infra/deploy/config.json", "docs/script.sh", "package-lock.json", "services/api/README.md"):
            with self.subTest(path=path):
                self.assertEqual("run", self.scope(self.commit(path, "changed")))

    def test_code_renamed_into_documentation_is_not_skipped(self):
        self.git("mv", "services/api/source.java", "README.md")
        self.git("commit", "-qm", "rename")
        self.assertEqual("run", self.scope(self.git("rev-parse", "HEAD")))

    def test_missing_invalid_and_equal_revisions_run(self):
        for base in ("", "not-a-sha", "f" * 40, self.base):
            with self.subTest(base=base):
                self.assertEqual("run", self.scope(self.base, base=base))

    def test_non_ancestor_baseline_runs(self):
        first = self.commit("docs/first.md", "first branch")
        self.git("checkout", "-q", "--detach", self.base)
        second = self.commit("docs/second.md", "second branch")
        self.assertEqual("run", self.scope(second, base=first))


if __name__ == "__main__":
    unittest.main()
