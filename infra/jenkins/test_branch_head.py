import io
import json
import unittest

from branch_head import branch_head

SHA = "0123456789abcdef0123456789abcdef01234567"


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class FakeOpener:
    def __init__(self, body):
        self.body = body
        self.requests = []

    def open(self, request, timeout):
        self.requests.append((request, timeout))
        return FakeResponse(json.dumps(self.body).encode())


class BranchHeadTests(unittest.TestCase):
    def test_returns_head_sha_with_token_header(self):
        opener = FakeOpener({"commit": {"id": SHA}})
        self.assertEqual(branch_head("develop", "token", opener), SHA)
        request, timeout = opener.requests[0]
        self.assertTrue(request.full_url.endswith("/repository/branches/develop"))
        self.assertEqual(request.get_header("Private-token"), "token")
        self.assertLessEqual(timeout, 10)

    def test_encodes_branch_path(self):
        opener = FakeOpener({"commit": {"id": SHA}})
        branch_head("feature/a-b", "token", opener)
        self.assertTrue(opener.requests[0][0].full_url.endswith("/repository/branches/feature%2Fa-b"))

    def test_rejects_missing_token_and_bad_input(self):
        opener = FakeOpener({"commit": {"id": SHA}})
        with self.assertRaises(ValueError):
            branch_head("develop", "", opener)
        with self.assertRaises(ValueError):
            branch_head("develop?x=1", "token", opener)
        self.assertEqual(opener.requests, [])

    def test_rejects_unexpected_response(self):
        for body in ({"commit": {"id": "not-a-sha"}}, {"message": "404"}, [], {"commit": {}}):
            with self.assertRaises(ValueError):
                branch_head("develop", "token", FakeOpener(body))


if __name__ == "__main__":
    unittest.main()
