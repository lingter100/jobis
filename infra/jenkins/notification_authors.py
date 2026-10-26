"""배포 SHA의 원본 MR 커밋 작성자와 실제 병합 계정을 조회한다."""

import json
import os
import re
import sys
import time
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT_URL = "https://lab.ssafy.com/s15-final/S15P31B103"
API_URL = "https://lab.ssafy.com/api/v4/projects/1457101"
UNAVAILABLE = "변경 작성자: 확인 불가\n병합 계정: 확인 불가"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # 인증 헤더가 다른 주소로 전달되지 않도록 고정 API의 리다이렉트를 거부한다.
        return None


class GitLab:
    def __init__(self, token):
        if not token:
            raise ValueError("API 인증정보 없음")
        self.token = token
        self.deadline = time.monotonic() + 30
        self.opener = build_opener(NoRedirect())
        self.cache = {}

    def request(self, path):
        if path not in self.cache:
            remaining = self.deadline - time.monotonic()
            if remaining <= 0 or len(self.cache) >= 120:
                raise TimeoutError("작성자 조회 제한 초과")
            request = Request(API_URL + path, headers={"PRIVATE-TOKEN": self.token})
            with self.opener.open(request, timeout=min(5, remaining)) as response:
                data = json.load(response)
                self.cache[path] = data, response.headers.get("X-Next-Page", "")
        return self.cache[path]

    def get(self, path):
        return self.request(path)[0]

    def list(self, path):
        result, page = [], "1"
        seen = set()
        while page:
            if not page.isdigit() or page in seen or len(seen) >= 10:
                raise ValueError("잘못된 API 페이지")
            seen.add(page)
            data, page = self.request(path + "?" + urlencode({"per_page": 100, "page": page}))
            if not isinstance(data, list):
                raise ValueError("잘못된 API 목록")
            result.extend(data)
        return result


class Attribution:
    def __init__(self, api):
        self.api = api
        self.resolved = {}
        self.visiting = set()
        self.groups = {}

    def merged_request(self, revision, target):
        matches = [mr for mr in self.api.list(f"/repository/commits/{revision}/merge_requests")
                   if mr.get("state") == "merged" and mr.get("target_branch") == target
                   and revision in (mr.get("merge_commit_sha"), mr.get("squash_commit_sha"))]
        if len(matches) > 1:
            raise ValueError("배포 커밋에 대응하는 MR이 여러 개임")
        return self.api.get(f"/merge_requests/{int(matches[0]['iid'])}") if matches else None

    def authors(self, mr):
        iid = int(mr["iid"])
        if iid in self.resolved:
            return self.resolved[iid]
        if iid in self.visiting or len(self.visiting) >= 10:
            raise ValueError("순환 또는 과도한 MR 연결")
        self.visiting.add(iid)
        names, direct = set(), set()
        commits = self.api.list(f"/merge_requests/{iid}/commits")
        children, covered = {}, set()
        for commit in commits:
            child = self.merged_request(commit["id"], mr["source_branch"])
            if child:
                children[commit["id"]] = child
                # 일반 merge는 자식 MR의 원본 커밋도 상위 MR에 함께 포함한다.
                # 순서와 무관하게 자식이 맡은 커밋을 먼저 모아 상위 MR의 중복 표시를 막는다.
                covered.update(item["id"] for item in self.api.list(f"/merge_requests/{int(child['iid'])}/commits"))
        for commit in commits:
            child = children.get(commit["id"])
            if child:
                names.update(self.authors(child))
            elif commit["id"] not in covered and len(commit["parent_ids"]) <= 1:
                name = commit.get("author_name", "").strip()
                if not name:
                    raise ValueError("원본 커밋 작성자 없음")
                direct.add(name)
        names.update(direct)
        if not names:
            raise ValueError("원본 작업 커밋 없음")
        if direct:
            self.groups[iid] = {"title": mr["title"], "authors": sorted(direct)}
        self.visiting.remove(iid)
        self.resolved[iid] = names
        return names

    def resolve(self, revision, branch):
        if not re.fullmatch(r"[0-9a-f]{40}", revision) or branch not in ("develop", "master"):
            raise ValueError("잘못된 배포 대상")
        mr = self.merged_request(revision, branch)
        if not mr:
            raise ValueError("배포 MR 확인 불가")
        names = sorted(self.authors(mr))
        user = mr.get("merge_user") or mr.get("merged_by") or {}
        return {"authors": names, "merger": user.get("name") or user.get("username") or "확인 불가",
                "iid": int(mr["iid"]), "groups": self.groups}


def plain(value):
    # Git 이름과 MR 제목은 표시 자료이며 Markdown·멘션 명령으로 해석하지 않는다.
    value = " ".join(str(value).split())
    value = re.sub(r"([\\`*_{}\[\]()<>!|])", r"\\\1", value)
    return value.replace("@", "@\u200b")


def render(result):
    names = result["authors"]
    authors = ", ".join(plain(name) for name in names[:12])
    if len(names) > 12:
        authors += f" 외 {len(names) - 12}명"
    iid = result["iid"]
    lines = [f"변경 작성자: {authors}", f"병합 계정: {plain(result['merger'])}",
             f"배포 MR: [!{iid}]({PROJECT_URL}/-/merge_requests/{iid})"]
    groups = sorted(result["groups"].items(), reverse=True)
    for number, group in groups[:10]:
        contributors = ", ".join(plain(name) for name in group["authors"][:12])
        if len(group["authors"]) > 12:
            contributors += f" 외 {len(group['authors']) - 12}명"
        lines.append(f"- [!{number}]({PROJECT_URL}/-/merge_requests/{number}) "
                     f"{plain(group['title'][:160])} · 작성자: {contributors}")
    if len(groups) > 10:
        lines.append(f"- 외 {len(groups) - 10}개 MR (배포 MR에서 확인)")
    return "\n".join(lines)


def main():
    try:
        api = GitLab(os.environ.get("GITLAB_API_TOKEN", ""))
        print(render(Attribution(api).resolve(sys.argv[1], sys.argv[2])))
    except Exception:
        # 응답 본문·예외 문자열에는 인증정보가 섞일 수 있어 로그에 남기지 않는다.
        print("작성자 정보 조회 실패. 기존 CI/CD 결과를 유지합니다.", file=sys.stderr)
        print(UNAVAILABLE)


if __name__ == "__main__":
    main()
