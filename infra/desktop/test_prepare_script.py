import re
import unittest
from pathlib import Path


class PrepareScriptTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.script = Path(__file__).with_name("prepare.sh").read_text(encoding="utf-8")

    def test_preview_builder_uses_bounded_compression_without_more_memory(self):
        docker_run = re.search(
            r"docker run --rm.*?jobis/desktop-builder:preview",
            self.script,
            re.DOTALL,
        )
        self.assertIsNotNone(docker_run)
        command = docker_run.group(0)
        self.assertIn("--memory=4g", command)
        self.assertIn("--env ELECTRON_BUILDER_COMPRESSION_LEVEL=5", command)

    def test_shared_builder_cache_is_not_deleted(self):
        self.assertNotRegex(self.script, r"rm\s+-rf\s+.*(?:state/cache|/cache)")


if __name__ == "__main__":
    unittest.main()
