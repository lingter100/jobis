"""개발 배포 설정에는 GPU 작업자 토큰의 해시만 둔다 (ADR-0147·0148). 토큰 원문을 넣는 실수를 막는다."""
import re
import unittest
from pathlib import Path


class GpuWorkerHashes(unittest.TestCase):
    def test_only_sha256_hashes_are_configured(self):
        text = (Path(__file__).resolve().parents[1] / "compose.dev.yml").read_text(encoding="utf-8")
        for name in ("NL_WORKER_TOKEN_SHA256", "POSTING_ANALYSIS_WORKER_TOKEN_SHA256"):
            value = re.search(rf'^\s+{name}: "([^"]*)"$', text, re.MULTILINE)
            self.assertIsNotNone(value, name)
            self.assertRegex(value.group(1), r"\A[0-9a-f]{64}\Z", name)
        self.assertNotRegex(text, r"(?m)^\s+(NL_WORKER_TOKEN|ANALYSIS_WORKER_TOKEN|POSTING_ANALYSIS_WORKER_TOKEN):")


if __name__ == "__main__":
    unittest.main()
