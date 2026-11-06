"""중앙 API만 호출할 수 있는 자소서 생성·첨삭 내부 라우트."""

import hmac
import json
import logging
import os
import re

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import ValidationError

from .cover_letter import (
    CoverLetterGenerationError,
    CoverLetterGenerationRequest,
    GmsCoverLetterClient,
)

router = APIRouter()
logger = logging.getLogger(__name__)
_REQUEST_ID = re.compile(r"^[a-f0-9-]{36}$")


def _validation_details(error: ValidationError) -> list[dict[str, str]]:
    details = []
    for item in error.errors(include_url=False, include_context=False, include_input=False)[:20]:
        location = ".".join(str(part) for part in item.get("loc", ())) or "$"
        details.append({"location": location, "type": str(item.get("type", "unknown"))})
    return details


@router.post("/internal/cover-letter/generate")
async def generate_cover_letter(request: Request, response: Response):
    request_id_header = request.headers.get("x-request-id", "")
    request_id = request_id_header if _REQUEST_ID.fullmatch(request_id_header) else "unavailable"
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
        decoded = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError, TypeError) as error:
        logger.warning(
            "자소서 AI 내부 요청 처리 실패. request_id=%s stage=request_json exception_class=%s",
            request_id,
            type(error).__name__,
        )
        raise HTTPException(422, "COVER_LETTER_AI_INVALID_REQUEST") from None

    try:
        payload = CoverLetterGenerationRequest.model_validate(decoded)
    except ValidationError as error:
        logger.warning(
            "자소서 AI 내부 요청 검증 실패. request_id=%s stage=request_schema error_count=%s errors=%s",
            request_id,
            error.error_count(),
            json.dumps(_validation_details(error), ensure_ascii=False, separators=(",", ":")),
        )
        raise HTTPException(422, "COVER_LETTER_AI_INVALID_REQUEST") from None

    try:
        result = await GmsCoverLetterClient.from_environment().generate(
            payload,
            request_id=request_id,
        )
    except CoverLetterGenerationError as error:
        raise HTTPException(error.status, error.code) from None
    except Exception as error:  # noqa: BLE001
        # 내부 서비스 경계의 미분류 예외가 사용자 입력 오류로 오인되지 않게 한다.
        logger.warning(
            "자소서 AI 생성 처리 실패. request_id=%s stage=generation_unhandled exception_class=%s",
            request_id,
            type(error).__name__,
        )
        raise HTTPException(502, "COVER_LETTER_AI_INTERNAL_ERROR") from None

    response.headers["Cache-Control"] = "no-store"
    return result.model_dump(by_alias=True)
