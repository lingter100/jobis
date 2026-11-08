"""GPU 작업자 경로가 Spring API가 아닌 AI로 가는지 확인하는 회귀 (ADR-0147)."""
import re
import unittest
from pathlib import Path


class GpuWorkerRoutes(unittest.TestCase):
    def setUp(self):
        self.text = (Path(__file__).resolve().parents[1] / "nginx-web.conf").read_text(encoding="utf-8")

    def _route(self, prefix):
        line = next(line.strip() for line in self.text.splitlines() if line.strip().startswith(f"location ~ ^/api/v1/{prefix}"))
        block = self.text[self.text.index(line):]
        return re.compile(line.removeprefix("location ~ ").removesuffix(" {")), block[:block.index("}")]

    def test_nl_worker_reaches_ai(self):
        route, block = self._route("nl-worker")
        for path in ["/api/v1/nl-worker/next", "/api/v1/nl-worker/results/12"]:
            self.assertIsNotNone(route.match(path), path)
        self.assertIsNone(route.match("/api/v1/nl-workers"))
        self.assertIn("proxy_pass http://$ai_upstream$request_uri;", block)
        self.assertIn("access_log off;", block)

    def test_worker_route_is_declared_before_generic_api(self):
        self.assertLess(self.text.index("location ~ ^/api/v1/nl-worker/"), self.text.index("location /api/ {"))


if __name__ == "__main__":
    unittest.main()
