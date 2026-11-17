import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from inputs import required, signature, stamp, verified_input
from unittest.mock import patch


class DesktopInputsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        self.revision = self.commit("apps/web/page.ts", "original")
        self.env = self.repo / "config.env"
        self.env.write_text("GOOGLE_OAUTH_CLIENT_ID=web\nGOOGLE_OAUTH_DESKTOP_CLIENT_ID=desktop\nGOOGLE_OAUTH_DESKTOP_CLIENT_SECRET=synthetic-only\n")
        self.state = self.repo / "private"
        self.public = self.repo / "public"
        self.state.mkdir()
        (self.public / "current").mkdir(parents=True)
        artifact = b"MZsynthetic-only-exe"
        (self.public / "current/app.exe").write_bytes(artifact)
        manifest = {"sha256": hashlib.sha256(artifact).hexdigest(), "bytes": len(artifact), "version": "fixture"}
        (self.public / "current/latest.json").write_text(json.dumps(manifest))
        (self.state / "published-inputs.json").write_text(json.dumps({"schemaVersion": 1,
            "sourceRevision": self.revision, "signature": signature(self.revision, self.env, self.repo), "manifest": manifest}))

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.repo, stderr=subprocess.DEVNULL).decode().strip()

    def commit(self, path, text):
        path = self.repo / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        self.git("add", "--", str(path.relative_to(self.repo)))
        self.git("commit", "-qm", "fixture")
        return self.git("rev-parse", "HEAD")

    def needs(self, revision=None):
        return required(revision or self.revision, self.state, self.public, self.env, self.repo)

    def test_backend_only_change_reuses_verified_public_artifact(self):
        revision = self.commit("services/api/source.java", "new backend")
        self.assertFalse(self.needs(revision))

    def test_web_desktop_runner_and_packaging_changes_build(self):
        for path in ("apps/web/page.ts", "apps/desktop/src/app.ts", "services/runner/src/tool.ts", "infra/desktop/prepare.sh", ".dockerignore"):
            with self.subTest(path=path):
                self.assertTrue(self.needs(self.commit(path, "changed")))

    def test_oauth_rotation_builds_without_exposing_values(self):
        with patch.dict("os.environ", {"DEPLOY_HOST": "changed.invalid"}):
            self.assertTrue(self.needs())
        self.env.write_text(self.env.read_text().replace("synthetic-only", "different-synthetic"))
        self.assertTrue(self.needs())

    def test_tampered_or_missing_artifact_builds(self):
        artifact = self.public / "current/app.exe"
        artifact.write_bytes(b"MZtampered")
        self.assertTrue(self.needs())
        artifact.unlink()
        self.assertTrue(self.needs())

    def test_unknown_and_corrupt_state_builds(self):
        (self.state / "published-inputs.json").write_text("broken")
        self.assertTrue(self.needs())
        self.assertTrue(self.needs("f" * 40))

    def test_public_manifest_change_and_missing_config_build(self):
        (self.public / "current/latest.json").write_text('{"version":"different"}')
        self.assertTrue(self.needs())
        self.env.unlink()
        self.assertTrue(self.needs())

    def test_cached_result_cannot_be_relabeled_after_oauth_rotation(self):
        with patch("inputs.signature", return_value="a" * 64):
            stamp(self.revision, self.state, self.env)
            self.assertEqual(self.revision, verified_input(self.revision, self.state, self.env)["sourceRevision"])
        with patch("inputs.signature", return_value="b" * 64):
            with self.assertRaises(ValueError):
                verified_input(self.revision, self.state, self.env)


if __name__ == "__main__":
    unittest.main()
