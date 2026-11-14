"""예외에 포함된 인증 URL·개인 본문을 진단 결과로 내보내지 않는다."""

import httpx


def error_summary(error: Exception) -> str:
    """종류와 HTTP 상태만 남긴다. 예외 메시지와 traceback은 비밀을 포함할 수 있다."""
    name = type(error).__name__
    if isinstance(error, httpx.HTTPStatusError):
        return f"{name} (HTTP {error.response.status_code})"
    return name
