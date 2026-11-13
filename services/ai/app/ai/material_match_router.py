"""중앙이 확인한 설명만 받아 자체 모델의 자료 참조 제안을 반환한다. 실행권은 없다."""

import asyncio
import hmac
import json
import os
import re
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .material_selection_protocol import messages, selection_schema, validate_selection
from .model_gate import ModelGate

router = APIRouter()
# 자동 입력의 모델 호출 전체가 함께 쓰는 문. 동시 실행 수와 대기는 model_gate에서 정한다.
_slot = ModelGate()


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
    material_ref: Annotated[str, Field(pattern=r"^r(?:[0-9]{1,2}|1[0-5][0-9])$")]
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
    candidates: Annotated[list[Candidate], Field(min_length=1, max_length=160)]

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


@dataclass(frozen=True)
class SelectionBackend:
    endpoint: str
    model: str
    model_ref: str


def configured_selection_backend(field_kind):
    """중앙이 확인한 필드 종류로만 라우팅한다. 후보 내용·정답·응답은 보지 않는다."""
    if field_kind not in {"input", "textarea", "editor", "file", "select", "radio"}:
        raise ValueError("MATERIAL_FIELD_KIND_INVALID")
    prefix = "MATERIAL_MATCH_"
    if field_kind != "file":
        override = tuple(os.environ.get("TEXT_MATERIAL_MATCH_" + key, "") for key in ("ENDPOINT", "MODEL", "MODEL_REF"))
        if any(override):
            if not all(override):
                raise ValueError("MATERIAL_TEXT_MODEL_NOT_CONFIGURED")
            prefix = "TEXT_MATERIAL_MATCH_"
    endpoint = local_endpoint(os.environ.get(prefix + "ENDPOINT", ""))
    model, model_ref = (os.environ.get(prefix + key, "") for key in ("MODEL", "MODEL_REF"))
    if any(not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,200}", value) for value in (model, model_ref)):
        raise ValueError("MATERIAL_MODEL_NOT_CONFIGURED")
    return SelectionBackend(endpoint, model, model_ref)


class MaterialTokenizerUnavailable(ValueError):
    """생성 전에 모델의 실제 길이 확인에 실패했다."""


class MaterialContextExceeded(ValueError):
    def __init__(self, count, maximum):
        super().__init__("MATERIAL_MODEL_CONTEXT_EXCEEDED")
        self.count, self.maximum = count, maximum


async def select(client, endpoint, model, item, requests=None):
    candidates = [c.model_dump(exclude_none=False) for c in item.candidates]
    presentation = "original" if item.field.kind == "file" else os.environ.get("TEXT_MATERIAL_MATCH_PRESENTATION", "original")
    body = {"model": model, "temperature": 0, "seed": 214, "max_tokens": 128,
            "add_generation_prompt": True, "add_special_tokens": False,
            "chat_template_kwargs": {"enable_thinking": False},
            "messages": messages(item.field.model_dump(), candidates, presentation=presentation),
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "material_selection", "strict": True, "schema": selection_schema(candidates)}}}
    # 행동 서비스가 local_endpoint를 가져가므로 호출 시 가져와 순환 초기화를 피한다.
    # 기존 messages/학습 계약은 그대로, 동일 대화와 출력 128 토큰을 실제 서버로 검사한다.
    from .web_action_service import TokenBudgetExceeded, TokenizerUnavailable, check_token_budget
    try:
        await check_token_budget(client, SimpleNamespace(endpoint=endpoint), body)
    except TokenBudgetExceeded as error:
        raise MaterialContextExceeded(error.count, error.maximum) from None
    except TokenizerUnavailable:
        raise MaterialTokenizerUnavailable("MATERIAL_TOKENIZER_UNAVAILABLE") from None
    if requests is not None:
        requests.count += 1  # 생성 요청을 보내려는 시점만 센다. tokenizer·대기 취소는 제외한다.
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


@dataclass
class ModelRequests:
    count: int = 0


async def select_with_policy(client, endpoint, model, item, policy, requests):
    if policy not in {"single", "order_consensus"}:
        raise ValueError("MATERIAL_POLICY_INVALID")
    if policy == "single":
        return await select(client, endpoint, model, item, requests)
    candidates = item.candidates
    count = len(candidates)
    offsets = sorted({0, count // 3, 2 * count // 3})
    selections = []
    for offset in offsets:
        ordered = candidates[offset:] + candidates[:offset]
        aliases = {f"r{i}": candidate.material_ref for i, candidate in enumerate(ordered)}
        variant = item.model_copy(update={"candidates": [
            candidate.model_copy(update={"material_ref": f"r{i}"}) for i, candidate in enumerate(ordered)]})
        selected = await select(client, endpoint, model, variant, requests)
        if selected is not None and selected not in aliases:
            raise ValueError("SELECTION_UNKNOWN")
        selections.append(aliases.get(selected))
    # 다수결로 불일치를 감추지 않는다. 일관된 오답은 여전히 통과할 수 있다.
    return selections[0] if selections[0] is not None and all(s == selections[0] for s in selections) else None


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
    policy = os.environ.get("MATERIAL_MATCH_POLICY", "order_consensus")
    if policy not in {"single", "order_consensus"}:
        raise HTTPException(503, "MATERIAL_MODEL_NOT_CONFIGURED")
    if os.environ.get("TEXT_MATERIAL_MATCH_PRESENTATION", "original") not in {"original", "generated-leaf.v1"}:
        raise HTTPException(503, "MATERIAL_MODEL_NOT_CONFIGURED")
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
    try:
        backends = [configured_selection_backend(item.field.kind) for item in batch.items]
    except ValueError:
        raise HTTPException(503, "MATERIAL_MODEL_NOT_CONFIGURED",
                            headers={"X-Material-Model-Requests": "0"}) from None
    # 응답의 model_ref는 하나다. 서로 다른 모델의 결과를 하나로 가장하지 않는다.
    backend = backends[0]
    if any(value != backend for value in backends[1:]):
        raise HTTPException(422, "MATERIAL_MIXED_BACKENDS_UNSUPPORTED",
                            headers={"X-Material-Model-Requests": "0"})
    requests = ModelRequests()
    try:
        async with _slot.use("MATERIAL_MODEL_BUSY"), asyncio.timeout(25), httpx.AsyncClient(timeout=10, follow_redirects=False, trust_env=False) as client:
            values = [{"field_ref": item.field_ref,
                       "material_ref": await select_with_policy(client, backend.endpoint, backend.model, item, policy, requests)} for item in batch.items]
    except MaterialContextExceeded as error:
        raise HTTPException(422, "MATERIAL_MODEL_CONTEXT_EXCEEDED", headers={
            "X-Material-Model-Ref": backend.model_ref, "X-Material-Model-Requests": str(requests.count),
            "X-Material-Input-Tokens": str(error.count),
            "X-Material-Max-Tokens": str(error.maximum)}) from None
    except MaterialTokenizerUnavailable:
        raise HTTPException(503, "MATERIAL_TOKENIZER_UNAVAILABLE",
                            headers={"X-Material-Model-Ref": backend.model_ref, "X-Material-Model-Requests": str(requests.count)}) from None
    except (ValueError, TypeError, KeyError, IndexError, httpx.HTTPError, TimeoutError):
        raise HTTPException(503, "MATERIAL_MODEL_UNAVAILABLE",
                            headers={"X-Material-Model-Ref": backend.model_ref, "X-Material-Model-Requests": str(requests.count)}) from None
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Material-Model-Requests"] = str(requests.count)
    response.headers["X-Material-Match-Policy"] = policy
    return {"contract_version": "material-match.v1", "model_ref": backend.model_ref, "suggestions": values}
