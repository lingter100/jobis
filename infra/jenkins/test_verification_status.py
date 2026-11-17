import unittest
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs
from verification_status import NoRedirect, report


class VerificationStatusTest(unittest.TestCase):
    def test_redirect_never_forwards_credential(self):
        with self.assertRaisesRegex(ValueError, "GITLAB_REDIRECT_REJECTED"):
            NoRedirect().redirect_request(None, None, 302, "redirect", {}, "https://other.invalid")

    def test_all_states_use_separate_context_without_token_in_payload(self):
        for state in ("pending", "running", "success", "failed", "canceled"):
            with self.subTest(state=state), patch("verification_status.urlopen") as call:
                response = MagicMock(status=201)
                call.return_value.__enter__.return_value = response
                report(state, "a" * 40, "synthetic-token", "https://jenkins.example/build/1")
                request = call.call_args.args[0]
                body = parse_qs(request.data.decode())
                self.assertEqual([state], body["state"])
                self.assertEqual(["jobis/post-deploy"], body["name"])
                self.assertNotIn(b"synthetic-token", request.data)

    def test_invalid_status_or_revision_never_calls_network(self):
        with patch("verification_status.urlopen") as call:
            for state, revision in (("bogus", "a" * 40), ("success", "invalid")):
                with self.assertRaises(ValueError):
                    report(state, revision, "synthetic-token", "https://jenkins.example")
            call.assert_not_called()


if __name__ == "__main__":
    unittest.main()
