"""중앙이 확인한 설명만 받아 자체 모델의 자료 참조 제안을 반환한다. 실행권은 없다."""

import asyncio
import hmac
import json
import os
import re
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .material_selection_protocol import messages, selection_schema, validate_selection

router = APIRouter()
_slot = asyncio.Semaphore(1)


def local_endpoint(value):
    url = urlsplit(value)
    if (url.scheme != "http" or url.hostname not in {"127.0.0.1", "localhost", "::1"}
            or url.username or url.password or url.query or url.fragment or url.path.rstrip("/") != "/v1"):
        raise ValueError("LOCAL_MODEL_ENDPOINT_REQUIRED")
    return value.rstrip("/")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Description(Strict):
    kind: Literal["input", "textarea", "editor", "file", "select", "radio"]
    label: Annotated[str, Field(min_length=1, max_length=10000)]
    required: bool
    max_length: Annotated[int, Field(ge=0, le=1000000)] | None
    accept: Annotated[str, Field(max_length=2000)]


class Candidate(Strict):
    material_ref: Annotated[str, Field(pattern=r"^r[0-9]{1,2}$")]
    kind: Literal["profile", "answer", "file"]
    label: Annotated[str, Field(min_length=1, max_length=2000)]
    question: Annotated[str, Field(max_length=2000)] | None
    application: Literal["selected"]
    boolean: None
    characters: Annotated[int, Field(ge=0, le=1000000)] | None
    utf16_units: Annotated[int, Field(ge=0, le=2000000)] | None
    media_type: Annotated[str, Field(max_length=150)] | None
    purpose: Annotated[str, Field(pattern=r"^[A-Z_]{1,40}$")] | None = None


class Item(Strict):
    field_ref: Annotated[str, Field(pattern=r"^q[0-7]$")]
    field: Description
    candidates: Annotated[list[Candidate], Field(min_length=1, max_length=40)]

    @model_validator(mode="after")
    def unique_refs(self):
        refs = [c.material_ref for c in self.candidates]
        if len(refs) != len(set(refs)):
            raise ValueError("DUPLICATE_REFERENCE")
        return self


class Batch(Strict):
    contract_version: Literal["material-match.v1"]
    items: Annotated[list[Item], Field(min_length=1, max_length=8)]

    @model_validator(mode="after")
    def unique_fields(self):
        refs = [item.field_ref for item in self.items]
        if len(refs) != len(set(refs)):
            raise ValueError("DUPLICATE_FIELD")
        return self


async def select(client, endpoint, model, item):
    candidates = [c.model_dump(exclude_none=False) for c in item.candidates]
    body = {"model": model, "temperature": 0, "seed": 214, "max_tokens": 128,
            "chat_template_kwargs": {"enable_thinking": False},
            "messages": messages(item.field.model_dump(), candidates),
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "material_selection", "strict": True, "schema": selection_schema(candidates)}}}
    async with client.stream("POST", endpoint + "/chat/completions", json=body) as response:
        if response.status_code != 200:
            raise ValueError("MODEL_UNAVAILABLE")
        data = bytearray()
        async for chunk in response.aiter_bytes():
            data.extend(chunk)
            if len(data) > 32768:
                raise ValueError("MODEL_RESPONSE_TOO_LARGE")
    result = json.loads(data)
    if not isinstance(result, dict) or not isinstance(result.get("choices"), list) or len(result["choices"]) != 1:
        raise ValueError("MODEL_RESPONSE_INVALID")
    choice = result["choices"][0]
    if choice["finish_reason"] != "stop":
        raise ValueError("INCOMPLETE_GENERATION")
    return validate_selection(json.loads(choice["message"]["content"]), candidates)


@router.post("/internal/material-match/suggest")
async def suggest(request: Request, response: Response):
    token = os.environ.get("FORM_OBSERVATION_TOKEN", "")
    if len(token) < 32:
        raise HTTPException(503, "MATERIAL_MODEL_NOT_CONFIGURED")
    if request.headers.get("origin") or not hmac.compare_digest(
            request.headers.get("authorization", ""), "Bearer " + token):
        raise HTTPException(401, "MATERIAL_MODEL_AUTH_REQUIRED")
    if os.environ.get("MATERIAL_MATCH_ENABLED") != "true":
        raise HTTPException(503, "MATERIAL_MODEL_NOT_CONFIGURED")
    model, model_ref = os.environ.get("MATERIAL_MATCH_MODEL", ""), os.environ.get("MATERIAL_MATCH_MODEL_REF", "")
    try:
        endpoint = local_endpoint(os.environ.get("MATERIAL_MATCH_ENDPOINT", ""))
        if not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,200}", model_ref) or not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,200}", model):
            raise ValueError()
    except ValueError:
        raise HTTPException(503, "MATERIAL_MODEL_NOT_CONFIGURED") from None
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > 300000:
            raise HTTPException(413, "MATERIAL_REQUEST_TOO_LARGE")
    try:
        batch = Batch.model_validate_json(raw)
    except ValueError:
        # 검증 오류에 입력 원문이 포함될 수 있어 상세 본문을 반환하지 않는다.
        raise HTTPException(422, "MATERIAL_REQUEST_INVALID") from None
    if _slot.locked():
        raise HTTPException(429, "MATERIAL_MODEL_BUSY")
    try:
        async with _slot, asyncio.timeout(25), httpx.AsyncClient(timeout=10, follow_redirects=False, trust_env=False) as client:
            values = [{"field_ref": item.field_ref,
                       "material_ref": await select(client, endpoint, model, item)} for item in batch.items]
    except (ValueError, TypeError, KeyError, IndexError, httpx.HTTPError, TimeoutError):
        raise HTTPException(503, "MATERIAL_MODEL_UNAVAILABLE") from None
    response.headers["Cache-Control"] = "no-store"
    return {"contract_version": "material-match.v1", "model_ref": model_ref, "suggestions": values}
