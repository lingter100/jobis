import hashlib
import json
import multiprocessing
import io
import os
from pathlib import Path
import tempfile
import subprocess
import unittest
from unittest.mock import patch
from release_state import ORIGIN, check_publish, check_web, reserve, sequence, verify


def allocate(args):
    return reserve(*args)


class ReleaseStateTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.state, self.public = self.root / "state", self.root / "public"
        self.public.mkdir()
        self.revision = "a" * 40

    def artifact(self, revision=None, version="0.1.0-preview.222"):
        revision = revision or self.revision
        folder = self.root / revision
        folder.mkdir(exist_ok=True)
        name = f"Jobis-Web-Preview-{version}-{revision[:8]}-x64.exe"
        data = b"MZ-small-test-fixture"
        (folder / name).write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        manifest = dict(schemaVersion=1, channel="preview", platform="win32", arch="x64",
                        version=version, downloadUrl=f"{ORIGIN}/downloads/web-preview/{name}",
                        bytes=len(data), sha256=digest)
        info = dict(version=version, sourceRevision=revision, artifact=name,
                    windowsVersion=f"0.1.0.{sequence(version)}", bytes=len(data), sha256=digest)
        (folder / "latest.json").write_text(json.dumps(manifest))
        (folder / "build-info.json").write_text(json.dumps(info))
        return folder, manifest

    def test_new_sha_increments_same_sha_reuses_and_failed_reservation_stays(self):
        self.assertEqual(reserve(self.state, self.public, self.revision), "0.1.0-preview.222")
        self.assertEqual(reserve(self.state, self.public, self.revision), "0.1.0-preview.222")
        self.assertEqual(reserve(self.state, self.public, "b" * 40), "0.1.0-preview.223")
        self.assertFalse((self.public / "current").exists())

    def test_published_version_sets_floor(self):
        previous = self.public / "releases/previous"
        previous.mkdir(parents=True)
        (previous / "latest.json").write_text(json.dumps({"version": "0.1.0-preview.300"}))
        self.assertEqual(reserve(self.state, self.public, self.revision), "0.1.0-preview.301")

    def test_concurrent_same_sha_gets_one_version(self):
        with multiprocessing.Pool(4) as pool:
            versions = pool.map(allocate, [(self.state, self.public, self.revision)] * 8)
        self.assertEqual(set(versions), {"0.1.0-preview.222"})

    def test_corrupt_state_fails_without_reset(self):
        self.state.mkdir()
        path = self.state / "versions.json"
        path.write_text("broken")
        with self.assertRaises(ValueError):
            reserve(self.state, self.public, self.revision)
        self.assertEqual(path.read_text(), "broken")

    def test_verified_output_and_corruption(self):
        folder, manifest = self.artifact()
        self.assertEqual(verify(folder, self.revision, manifest["version"]), manifest)
        name = json.loads((folder / "build-info.json").read_text())["artifact"]
        (folder / name).write_bytes(b"MZ-modified")
        with self.assertRaisesRegex(ValueError, "ARTIFACT_METADATA_MISMATCH"):
            verify(folder, self.revision, manifest["version"])

    def test_other_source_or_manifest_cannot_be_published(self):
        folder, manifest = self.artifact()
        manifest["downloadUrl"] = "https://example.com/other.exe"
        (folder / "latest.json").write_text(json.dumps(manifest))
        with self.assertRaisesRegex(ValueError, "ARTIFACT_METADATA_MISMATCH"):
            verify(folder, self.revision, manifest["version"])
        with self.assertRaises(ValueError):
            verify(folder, "b" * 40, manifest["version"])

    def test_out_of_order_publish_fails_and_same_output_is_idempotent(self):
        _, manifest = self.artifact()
        current = self.public / "current"
        current.mkdir()
        path = current / "latest.json"
        path.write_text(json.dumps(manifest))
        check_publish(manifest, self.public)
        with self.assertRaisesRegex(ValueError, "VERSION_ALREADY_PUBLISHED"):
            check_publish({**manifest, "sha256": "b" * 64}, self.public)
        path.write_text(json.dumps({**manifest, "version": "0.1.0-preview.223"}))
        with self.assertRaisesRegex(ValueError, "STALE_DESKTOP_RELEASE"):
            check_publish(manifest, self.public)

    def test_deployed_web_gate(self):
        for data in [{"revision": "b" * 40, "environment": "dev"},
                     {"revision": self.revision, "environment": "prod"}]:
            with patch("release_state.urlopen", return_value=io.BytesIO(json.dumps(data).encode())):
                with self.assertRaisesRegex(ValueError, "DEPLOYED_WEB_REVISION_MISMATCH"):
                    check_web(self.revision)
        data = {"revision": self.revision, "environment": "dev"}
        with patch("release_state.urlopen", return_value=io.BytesIO(json.dumps(data).encode())):
            check_web(self.revision)

    def test_http_failure_restores_previous_link(self):
        # HTTP 결과만 대체하며 실제 게시 스크립트와 파일 검증을 실행한다.
        repo = Path(__file__).resolve().parents[2]
        work = self.root / "workspace"
        (work / "infra/desktop").mkdir(parents=True)
        (work / "infra/deploy").mkdir()
        for relative in ["infra/desktop/publish.sh", "infra/deploy/publish-web-preview.sh"]:
            source = (repo / relative).read_text().replace(
                "/var/www/jobis-downloads/web-preview", str(self.public))
            if relative.endswith("desktop/publish.sh"):
                # 웹 SHA gate는 위 단위 시험으로 검사하며 이 시험은 전환 후 실패 복구에 한정한다.
                source = source.replace("release_state.py publish-check", "release_state.py verify")
            (work / relative).write_text(source)
        (work / "infra/desktop/release_state.py").write_text((repo / "infra/desktop/release_state.py").read_text())
        version = reserve(self.state, self.public, self.revision)
        folder, manifest = self.artifact(version=version)
        result = self.state / "builds" / self.revision / "result"
        result.parent.mkdir(parents=True)
        folder.rename(result)
        old = self.public / "releases/Jobis-Web-Preview-0.1.0-preview.221-12345678-x64.exe"
        old.mkdir(parents=True)
        (old / "latest.json").write_text(json.dumps({"version": "0.1.0-preview.221"}))
        (old / "app.exe").write_bytes(b"MZ-old")
        (self.public / "current").symlink_to(old.relative_to(self.public))
        rollback = self.public / "releases/Jobis-Web-Preview-0.1.0-preview.220-87654321-x64.exe"
        rollback.mkdir()
        (rollback / "latest.json").write_text(json.dumps({"version": "0.1.0-preview.220"}))
        (self.public / "previous").symlink_to(rollback.relative_to(self.public))
        mockbin = self.root / "bin"
        mockbin.mkdir()
        fake = mockbin / "curl"
        fake.write_text("#!/bin/sh\nexit 22\n")
        fake.chmod(0o755)
        env = {**os.environ, "JOBIS_DESKTOP_STATE_DIR": str(self.state),
               "PATH": str(mockbin) + ":" + os.environ["PATH"]}
        completed = subprocess.run(["bash", "infra/desktop/publish.sh", self.revision],
                                   cwd=work, env=env, capture_output=True, text=True)
        self.assertEqual(completed.returncode, 1, completed.stdout + completed.stderr)
        self.assertEqual((self.public / "current").resolve(), old)
        self.assertEqual((self.public / "previous").resolve(), rollback)
        self.assertEqual((old / "app.exe").read_bytes(), b"MZ-old")


if __name__ == "__main__":
    unittest.main()
