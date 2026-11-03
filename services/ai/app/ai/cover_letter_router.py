"""중앙 API만 호출할 수 있는 자소서 생성·첨삭 내부 라우트."""

import hmac
import json
import os

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import ValidationError

from .cover_letter import (
    CoverLetterGenerationError,
    CoverLetterGenerationRequest,
    OpenAICoverLetterClient,
)

router = APIRouter()


@router.post("/internal/cover-letter/generate")
async def generate_cover_letter(request: Request, response: Response):
    token = os.environ.get("COVER_LETTER_AI_INTERNAL_TOKEN", "")
    if len(token) < 32:
        raise HTTPException(503, "COVER_LETTER_AI_NOT_CONFIGURED")
    if request.headers.get("origin") or not hmac.compare_digest(
        request.headers.get("authorization", ""), "Bearer " + token
    ):
        raise HTTPException(401, "COVER_LETTER_AI_AUTH_REQUIRED")

    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 256_000:
            raise HTTPException(413, "COVER_LETTER_AI_REQUEST_TOO_LARGE")

    try:
        payload = CoverLetterGenerationRequest.model_validate(json.loads(body))
        result = await OpenAICoverLetterClient.from_environment().generate(payload)
    except (ValidationError, ValueError, TypeError, json.JSONDecodeError):
        raise HTTPException(422, "COVER_LETTER_AI_INVALID_REQUEST") from None
    except CoverLetterGenerationError as error:
        raise HTTPException(error.status, error.code) from None

    response.headers["Cache-Control"] = "no-store"
    return result.model_dump(by_alias=True)
