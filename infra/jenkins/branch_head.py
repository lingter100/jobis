"""브랜치의 최신 커밋 SHA를 조회한다. 배포 뒤 검사가 더 새 커밋에 밀렸는지 확인하는 데 쓴다."""

import json
import os
import re
import sys
from urllib.parse import quote
from urllib.request import Request, build_opener

from notification_authors import API_URL, NoRedirect


def branch_head(branch, token, opener=None):
    if not token:
        raise ValueError("API 인증정보 없음")
    if not re.fullmatch(r"[A-Za-z0-9._/-]{1,100}", branch):
        raise ValueError("잘못된 브랜치 이름")
    request = Request(
        f"{API_URL}/repository/branches/{quote(branch, safe='')}",
        headers={"PRIVATE-TOKEN": token},
    )
    with (opener or build_opener(NoRedirect())).open(request, timeout=10) as response:
        data = json.load(response)
    sha = data.get("commit", {}).get("id", "") if isinstance(data, dict) else ""
    if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("잘못된 커밋 SHA")
    return sha


if __name__ == "__main__":
    # 조회 실패는 0이 아닌 종료 코드만 돌려준다. 호출한 쪽은 검사를 계속한다.
    try:
        print(branch_head(sys.argv[1], os.environ.get("GITLAB_API_TOKEN", "")))
    except Exception:
        sys.exit(1)
