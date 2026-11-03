"""공개 로고/메타데이터를 AI로 전달하고 개인 API와 섞지 않는 경로 회귀."""
import re
import unittest
from pathlib import Path


class PublicLogoRoutes(unittest.TestCase):
    def setUp(self):
        text=(Path(__file__).resolve().parents[1]/"nginx-web.conf").read_text(encoding="utf-8")
        line=next(line.strip() for line in text.splitlines() if line.strip().startswith("location ~ ^/api/v1/(job-postings|"))
        self.route=re.compile(line.removeprefix("location ~ ").removesuffix(" {"))

    def test_public_logo_and_metadata_reach_ai(self):
        for path in ["/api/v1/job-postings", "/api/v1/companies", "/api/v1/companies/discover?page=1", "/api/v1/companies/1234567890123/insights", "/api/v1/job-posting-metadata?ids=demo-1", "/api/v1/company-logos/"+"a"*64+".png", "/api/v1/company-logos/"+"b"*64+".svg"]:
            self.assertIsNotNone(self.route.match(path.split("?",1)[0]),path)

    def test_auth_and_private_documents_keep_existing_business_route(self):
        for path in ["/api/v1/auth/me","/api/v1/career-materials","/api/v1/job-postings-private", "/api/v1/companies-private"]:
            self.assertIsNone(self.route.match(path),path)
