"""외부 클라이언트의 Forwarded가 API의 IP 제한을 바꾸지 못하게 한다."""

import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


class ForwardedHeadersTest(unittest.TestCase):
    def test_outer_proxy_overwrites_client_identity_in_every_location(self):
        text = (ROOT / "infra/jenkins/nginx-https.conf").read_text(encoding="utf-8")
        locations = re.findall(r"location\s+[^\n]+\{([^{}]*)\}", text)
        proxies = [block for block in locations if "proxy_pass " in block]
        self.assertGreaterEqual(len(proxies), 5)
        for block in proxies:
            with self.subTest(proxy=block.split("proxy_pass ", 1)[1].split(";", 1)[0]):
                self.assertIn('proxy_set_header Forwarded "";', block)
                self.assertIn("proxy_set_header X-Forwarded-For $remote_addr;", block)
                self.assertIn("proxy_set_header X-Real-IP $remote_addr;", block)

    def test_container_proxy_also_discards_rfc_forwarded_header(self):
        text = (ROOT / "infra/deploy/nginx-web.conf").read_text(encoding="utf-8")
        server_headers = text.split("location = /health/web", 1)[0]
        self.assertIn('proxy_set_header Forwarded "";', server_headers)
        # 개별 location의 proxy_set_header는 서버 수준 헤더 상속을 끊는다.
        for block in re.findall(r"location\s+[^\n]+\{([^{}]*)\}", text):
            if "proxy_pass " in block and "proxy_set_header " in block:
                self.assertIn('proxy_set_header Forwarded "";', block)


if __name__ == "__main__":
    unittest.main()
