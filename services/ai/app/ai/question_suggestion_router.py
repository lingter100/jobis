"""중앙이 검증한 PC 문항 작업만 기존 모델에 전달한다. 브라우저/DB 쓰기는 없다."""
import asyncio
import hmac
import os

import httpx
from fastapi import APIRouter, HTTPException, Request, Response

from .material_match_router import _slot
from .question_suggestion import QuestionObservation, propose, validate
from .web_action_formatter import FormatterUnavailable
from .web_action_service import TokenBudgetExceeded, TokenizerUnavailable, configured_backend, https_origin

router = APIRouter()


@router.post("/internal/question-selection/suggest")
async def suggest(request: Request, response: Response):
    token = os.environ.get("FORM_OBSERVATION_TOKEN", "")
    if len(token) < 32 or os.environ.get("WEB_ACTION_ENABLED") != "true":
        raise HTTPException(503, "QUESTION_MODEL_NOT_CONFIGURED")
    auth = request.headers.get("authorization", "")
    if request.headers.get("origin") or request.headers.get("cookie") or not auth.isascii() or not hmac.compare_digest(auth, "Bearer "+token):
        raise HTTPException(401, "QUESTION_MODEL_AUTH_REQUIRED")
    try:
        https_origin(request.headers.get("x-jobis-page-origin", ""))
    except ValueError:
        raise HTTPException(422, "QUESTION_MODEL_ORIGIN_INVALID") from None
    try:
        backend = configured_backend()
    except ValueError:
        raise HTTPException(503, "QUESTION_MODEL_NOT_CONFIGURED") from None
    data = bytearray()
    async for part in request.stream():
        data.extend(part)
        if len(data) > 524288:
            raise HTTPException(413, "QUESTION_MODEL_REQUEST_TOO_LARGE")
    try:
        observation = QuestionObservation.model_validate_json(data)
    except ValueError:
        raise HTTPException(422, "QUESTION_MODEL_REQUEST_INVALID") from None
    if _slot.locked():
        raise HTTPException(429, "QUESTION_MODEL_BUSY")
    headers = {"Cache-Control": "no-store", "X-Question-Model-Ref": backend.model_ref}
    try:
        async with _slot, asyncio.timeout(25), httpx.AsyncClient(timeout=10, follow_redirects=False, trust_env=False) as client:
            result = validate(await propose(client, backend, observation), observation.observed())
    except FormatterUnavailable:
        raise HTTPException(503, "QUESTION_MODEL_NOT_CONFIGURED", headers=headers) from None
    except TokenBudgetExceeded:
        raise HTTPException(422, "QUESTION_MODEL_CONTEXT_EXCEEDED", headers=headers) from None
    except TokenizerUnavailable:
        raise HTTPException(503, "QUESTION_TOKENIZER_UNAVAILABLE", headers=headers) from None
    except (ValueError, TypeError, KeyError, IndexError, httpx.HTTPError, TimeoutError):
        raise HTTPException(503, "QUESTION_MODEL_UNAVAILABLE", headers=headers) from None
    response.headers.update(headers)
    return {**result, "model_ref": backend.model_ref}
