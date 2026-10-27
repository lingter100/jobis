"""중앙 연결 API 소비자. endpoint 제공 전에는 사용할 수 없으며 대체 ID를 발급하지 않는다."""

import re
from datetime import datetime
from urllib.parse import urlsplit

import httpx

from .intake_contract import aware_time
from .session_form_contract import CentralFormBinding


class BindingError(Exception):
    pass


def load_binding(application_ref: str, *, endpoint: str, token: str, principal_id: str,
                 runner_job_ref: str, now: datetime, client: httpx.Client | None = None) -> CentralFormBinding:
    """GET 경로는 계약 제안이다. 현재 중앙 구현이 있다는 뜻이 아니다."""
    url = urlsplit(endpoint)
    if (url.scheme != "https" or not url.hostname or url.username or url.password or url.query or url.fragment
            or url.path != "/internal/application-form-bindings" or any(ord(c) < 33 for c in endpoint)
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,199}", application_ref)
            or len(token) < 32 or "\r" in token or "\n" in token
            or not isinstance(now, datetime) or now.tzinfo is None or now.utcoffset() is None):
        raise BindingError("BINDING_CONFIG_INVALID")
    if client is None:
        with httpx.Client(timeout=10, trust_env=False) as fresh:
            return load_binding(application_ref, endpoint=endpoint, token=token, principal_id=principal_id,
                                runner_job_ref=runner_job_ref, now=now, client=fresh)
    try:
        with client.stream("GET", endpoint + "/" + application_ref,
                           headers={"Authorization": "Bearer " + token}, follow_redirects=False) as response:
            if response.status_code in (401, 403):
                raise BindingError("BINDING_ACCESS_DENIED")
            if response.status_code in (404, 405, 501):
                raise BindingError("BINDING_NOT_AVAILABLE")
            if response.status_code != 200:
                raise BindingError("BINDING_UNAVAILABLE")
            raw = bytearray()
            for chunk in response.iter_bytes():
                raw.extend(chunk)
                if len(raw) > 500_000:
                    raise BindingError("BINDING_RESPONSE_INVALID")
        binding = CentralFormBinding.model_validate_json(raw)
        if (binding.application.application_ref != application_ref or binding.application.owner_id != principal_id
                or binding.runner_job_ref != runner_job_ref):
            raise BindingError("BINDING_ACCESS_DENIED")
        if not aware_time(binding.issued_at) <= now < aware_time(binding.expires_at):
            raise BindingError("BINDING_EXPIRED")
        return binding
    except httpx.HTTPError:
        raise BindingError("BINDING_UNAVAILABLE") from None
    except (ValueError, TypeError):
        raise BindingError("BINDING_RESPONSE_INVALID") from None
