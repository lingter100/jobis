"""공개 양식 플랫폼 분기. 주소만으로 지원 문항의 존재를 확정하지 않는다."""

import re
from urllib.parse import urlsplit

from . import greenhouse_form


def target(url: str) -> tuple[str, str, str]:
    """플랫폼, 출처 키, 정규 지원 URL. 중앙과 같은 제한 문법을 적용한다."""
    if not isinstance(url, str) or len(url) > 2048 or any(ord(c) < 33 for c in url):
        raise ValueError("지원 주소 오류")
    try:
        board, job = greenhouse_form.target(url)
        return "greenhouse", f"greenhouse:{board}:{job}", url
    except ValueError:
        pass
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != "toss.im" or parsed.fragment:
        raise ValueError("지원 플랫폼 미지원")
    match = re.fullmatch(r"/career/apply/basic/([1-9][0-9]{0,19})", parsed.path)
    if match and not parsed.query:
        job = match.group(1)
    elif parsed.path == "/career/job-detail" and re.fullmatch(r"job_id=[1-9][0-9]{0,19}", parsed.query):
        job = parsed.query[7:]
    else:
        raise ValueError("지원 주소 오류")
    return "toss", f"toss:{job}", f"https://toss.im/career/apply/basic/{job}"


def observe(url: str):
    platform, _, canonical = target(url)
    if platform == "greenhouse":
        return greenhouse_form.observe(canonical)
    from .toss_form import observe as toss_observe

    return toss_observe(canonical)
