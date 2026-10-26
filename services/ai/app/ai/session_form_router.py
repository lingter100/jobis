"""중앙 API만 호출하는 private 관찰 검증. 쿠키나 로그인 입력을 받지 않는다."""
import hmac
import json
import os
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, Response

from .session_form import bind_session_form
from .session_form_contract import seal_capture

router = APIRouter()


@router.post("/internal/session-form/prepare")
async def prepare(request: Request, response: Response):
    token = os.environ.get("FORM_OBSERVATION_TOKEN", "")
    if len(token) < 32:
        raise HTTPException(503, "FORM_SERVICE_NOT_CONFIGURED")
    if request.headers.get("origin") or not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + token):
        raise HTTPException(401, "FORM_SERVICE_AUTH_REQUIRED")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 2_000_000:
            raise HTTPException(413, "FORM_TOO_LARGE")
    try:
        data = json.loads(body)
        capture = seal_capture(data["capture"]).model_dump()
        result = bind_session_form(capture, data["binding"], principal_id=data["principalId"],
                                   runner_job_ref=data["runnerJobRef"], now=datetime.now(UTC))
    except (ValueError, TypeError, KeyError):
        raise HTTPException(400, "FORM_INVALID") from None
    response.headers["Cache-Control"] = "no-store"
    return result
