"""중앙 서비스 전용 행동 제안. 반환된 ref는 PC 관찰·자료 권한 검증을 대신하지 않는다."""

import asyncio
import hmac
import os

import httpx
from fastapi import APIRouter, HTTPException, Request, Response

from .material_match_router import _slot
from .web_action_formatter import FormatterUnavailable
from .web_action_protocol import MAX_REQUEST_BYTES, Observation, validate_action
from .web_action_service import TokenBudgetExceeded, TokenizerUnavailable, configured_backend, https_origin, propose

router = APIRouter()


@router.post("/internal/web-action/suggest")
async def suggest(request: Request, response: Response):
    token = os.environ.get("FORM_OBSERVATION_TOKEN", "")
    if len(token) < 32:
        raise HTTPException(503, "WEB_ACTION_NOT_CONFIGURED")
    if request.headers.get("origin") or not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + token):
        raise HTTPException(401, "WEB_ACTION_AUTH_REQUIRED")
    if os.environ.get("WEB_ACTION_ENABLED") != "true":
        raise HTTPException(503, "WEB_ACTION_NOT_CONFIGURED")
    try:
        backend = configured_backend()
    except ValueError:
        raise HTTPException(503, "WEB_ACTION_NOT_CONFIGURED",
                            headers={"X-Web-Action-Model-Requests": "0"}) from None
    try:
        https_origin(request.headers.get("x-jobis-page-origin", ""))
    except ValueError:
        raise HTTPException(422, "WEB_ACTION_ORIGIN_INVALID") from None
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > MAX_REQUEST_BYTES:
            raise HTTPException(413, "WEB_ACTION_REQUEST_TOO_LARGE")
    try:
        observation = Observation.model_validate_json(raw)
    except ValueError:
        # Pydantic 상세 오류에 들어갈 수 있는 DOM·자료 원문을 반환하지 않는다.
        raise HTTPException(422, "WEB_ACTION_REQUEST_INVALID") from None
    if _slot.locked():
        raise HTTPException(429, "WEB_ACTION_MODEL_BUSY")
    attempted = 0
    try:
        # 자료 매칭과 동일 슬롯을 사용하므로 GPU 호출을 겹쳐 시작하지 않는다.
        async with _slot, asyncio.timeout(25), httpx.AsyncClient(
                timeout=10, follow_redirects=False, trust_env=False) as client:
            attempted = 1
            value = await propose(client, backend, observation)
            value = validate_action(value, observation.observed())
    except FormatterUnavailable:
        raise HTTPException(503, "WEB_ACTION_NOT_CONFIGURED",
                            headers={"Cache-Control": "no-store", "X-Web-Action-Model-Ref": backend.model_ref, "X-Web-Action-Model-Requests": "0"}) from None
    except TokenBudgetExceeded as error:
        raise HTTPException(422, "WEB_ACTION_MODEL_CONTEXT_EXCEEDED", headers={
            "Cache-Control": "no-store", "X-Web-Action-Model-Ref": backend.model_ref, "X-Web-Action-Model-Requests": "0",
            "X-Web-Action-Input-Tokens": str(error.count),
            "X-Web-Action-Max-Tokens": str(error.maximum)}) from None
    except TokenizerUnavailable:
        raise HTTPException(503, "WEB_ACTION_TOKENIZER_UNAVAILABLE",
                            headers={"Cache-Control": "no-store", "X-Web-Action-Model-Ref": backend.model_ref, "X-Web-Action-Model-Requests": "0"}) from None
    except (ValueError, TypeError, KeyError, IndexError, httpx.HTTPError, TimeoutError):
        raise HTTPException(503, "WEB_ACTION_MODEL_UNAVAILABLE",
                            headers={"X-Web-Action-Model-Ref": backend.model_ref, "X-Web-Action-Model-Requests": str(attempted)}) from None
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Web-Action-Model-Requests"] = str(attempted)
    response.headers["X-Web-Action-Model-Ref"] = backend.model_ref
    return value
