"""원본 작성자 추적과 조회 실패 경계를 외부 전송 없이 검증한다."""

import contextlib
import io
import unittest
from unittest.mock import patch

from notification_authors import Attribution, GitLab, NoRedirect, UNAVAILABLE, main, render


def sha(number):
    return f"{number:040x}"


def commit(number, author, merge=False):
    return {"id": sha(number), "author_name": author,
            "parent_ids": [sha(0), sha(99)] if merge else [sha(0)]}


def mr(number, source, target, merge, squash=None):
    return {"iid": number, "source_branch": source, "target_branch": target, "state": "merged",
            "merge_commit_sha": sha(merge), "squash_commit_sha": sha(squash) if squash else None,
            "merge_user": {"name": "배포 봇"}, "title": f"변경 {number}"}


class FakeAPI:
    def __init__(self):
        self.mrs = {42: mr(42, "feature/a", "develop", 10, 11),
                    43: mr(43, "develop", "master", 20),
                    44: mr(44, "feature/b", "develop", 30)}
        self.commits = {42: [commit(1, "홍길동"), commit(2, "홍길동"), commit(3, "Alice")],
                        43: [commit(10, "배포 봇", True), commit(11, "배포 봇"),
                             commit(30, "다른 병합자", True)],
                        44: [commit(4, "Bob")]}

    def get(self, path):
        return self.mrs[int(path.split("/")[-1])]

    def list(self, path):
        if path.startswith("/repository/commits/"):
            revision = path.split("/")[3]
            # GitLab은 해당 커밋을 포함한 상위 MR도 반환할 수 있다.
            return [item for item in self.mrs.values()
                    if revision in (item["merge_commit_sha"], item["squash_commit_sha"])] + [self.mrs[43]]
        return self.commits[int(path.split("/")[2])]


class AttributionTest(unittest.TestCase):
    def setUp(self):
        self.api = FakeAPI()
        # 상위 MR 자체를 조회할 때 같은 MR을 두 번 반환하지 않는다.
        original = self.api.list
        self.api.list = lambda path: list({item["iid"]: item for item in original(path)}.values()) \
            if path.startswith("/repository/") else original(path)

    def test_develop_uses_original_authors_and_deduplicates_names(self):
        result = Attribution(self.api).resolve(sha(10), "develop")
        self.assertEqual(result["authors"], ["Alice", "홍길동"])
        self.assertEqual(result["merger"], "배포 봇")
        self.assertEqual(set(result["groups"]), {42})

    def test_master_expands_squashed_mrs_without_counting_merge_bots(self):
        result = Attribution(self.api).resolve(sha(20), "master")
        self.assertEqual(result["authors"], ["Alice", "Bob", "홍길동"])
        self.assertEqual(set(result["groups"]), {42, 44})
        text = render(result)
        self.assertIn("변경 작성자: Alice, Bob, 홍길동", text)
        self.assertIn("배포 MR: [!43]", text)
        self.assertIn("변경 44 · 작성자: Bob", text)

    def test_unmatched_upstream_merge_does_not_become_an_author(self):
        self.api.commits[42].append(commit(90, "상위 브랜치 병합 봇", True))
        self.assertNotIn("상위 브랜치 병합 봇", Attribution(self.api).resolve(sha(10), "develop")["authors"])

    def test_unsquashed_child_commits_are_not_repeated_under_release_mr(self):
        # GitLab의 운영 MR에는 자식 merge와 그 원본 커밋이 함께 나온다.
        for originals_first in (True, False):
            originals = self.api.commits[44]
            merges = [commit(30, "병합 봇", True)]
            self.api.commits[43] = originals + merges if originals_first else merges + originals
            result = Attribution(self.api).resolve(sha(20), "master")
            self.assertEqual(result["authors"], ["Bob"])
            self.assertEqual(set(result["groups"]), {44})

    def test_missing_or_wrong_branch_mr_is_not_guessed(self):
        for revision, branch in [(sha(10), "master"), (sha(99), "develop"), ("HEAD", "develop")]:
            with self.subTest(revision=revision, branch=branch), self.assertRaises(ValueError):
                Attribution(self.api).resolve(revision, branch)

    def test_missing_original_author_is_not_replaced_with_mr_author(self):
        self.api.commits[42][0]["author_name"] = ""
        with self.assertRaises(ValueError):
            Attribution(self.api).resolve(sha(10), "develop")

    def test_empty_mr_does_not_claim_bot_as_author(self):
        self.api.commits[42] = []
        with self.assertRaises(ValueError):
            Attribution(self.api).resolve(sha(10), "develop")

    def test_legacy_merger_and_missing_merger(self):
        self.api.mrs[42].pop("merge_user")
        self.api.mrs[42]["merged_by"] = {"name": "이전 API 계정"}
        self.assertEqual(Attribution(self.api).resolve(sha(10), "develop")["merger"], "이전 API 계정")
        self.api.mrs[42].pop("merged_by")
        self.assertEqual(Attribution(self.api).resolve(sha(10), "develop")["merger"], "확인 불가")

    def test_ambiguous_or_cyclic_mrs_fail_closed(self):
        self.api.mrs[45] = mr(45, "feature/c", "develop", 10)
        with self.assertRaises(ValueError):
            Attribution(self.api).resolve(sha(10), "develop")
        del self.api.mrs[45]
        self.api.mrs[42]["source_branch"] = "develop"
        self.api.commits[42] = [commit(10, "봇", True)]
        with self.assertRaises(ValueError):
            Attribution(self.api).resolve(sha(10), "develop")

    def test_markdown_mentions_and_long_release_are_bounded(self):
        result = Attribution(self.api).resolve(sha(10), "develop")
        result["authors"] = ["@channel\n[링크](https://example.com)"]
        result["groups"] = {number: {"title": "변경", "authors": ["작성자"]} for number in range(15)}
        text = render(result)
        self.assertNotIn("@channel", text)
        self.assertIn("\\[링크\\]", text)
        self.assertIn("외 5개 MR", text)
        self.assertEqual(text.count(" · 작성자:"), 10)


class ClientTest(unittest.TestCase):
    def test_pagination_collects_all_pages_and_rejects_loops(self):
        api = GitLab("test-token")
        api.cache = {"/items?per_page=100&page=1": ([1], "2"),
                     "/items?per_page=100&page=2": ([2], "")}
        self.assertEqual(api.list("/items"), [1, 2])
        api.cache["/items?per_page=100&page=2"] = ([2], "1")
        with self.assertRaises(ValueError):
            api.list("/items")

    def test_expired_budget_missing_token_and_redirect_are_rejected(self):
        api = GitLab("test-token")
        api.deadline = 0
        with self.assertRaises(TimeoutError):
            api.get("/items")
        with self.assertRaises(ValueError):
            GitLab("")
        self.assertIsNone(NoRedirect().redirect_request(None, None, 302, "", {}, "https://other.example"))

    def test_api_failure_keeps_notification_available_without_secret_output(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        with patch("notification_authors.GitLab", side_effect=OSError("secret-token")), \
                contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            main()
        self.assertEqual(stdout.getvalue().strip(), UNAVAILABLE)
        self.assertNotIn("secret-token", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
