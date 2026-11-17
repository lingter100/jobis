"""배포 성공과 후속 검사 결과를 서로 다른 GitLab 상태로 보고한다."""

import os
import re
import sys
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("GITLAB_REDIRECT_REJECTED")


urlopen = build_opener(NoRedirect()).open


def report(state, revision, token, build_url):
    if state not in ("pending", "running", "success", "failed", "canceled") or not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("INVALID_VERIFICATION_STATUS")
    body = urlencode({"state": state, "name": "jobis/post-deploy", "target_url": build_url}).encode()
    request = Request(f"https://lab.ssafy.com/api/v4/projects/s15-final%2FS15P31B103/statuses/{revision}",
                      data=body, headers={"PRIVATE-TOKEN": token}, method="POST")
    with urlopen(request, timeout=15) as response:
        if response.status != 201:
            raise ValueError("VERIFICATION_STATUS_REJECTED")


if __name__ == "__main__":
    report(sys.argv[1], sys.argv[2], os.environ["GITLAB_API_TOKEN"], os.environ["BUILD_URL"])
