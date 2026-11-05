"""기존 자체 모델에서 제한된 행동 제안을 얻는다. 브라우저·자료·DB에는 접근하지 않는다."""

import asyncio
import json
import os
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx

from .material_match_router import local_endpoint
from .web_action_formatter import configured_format, messages_for_model
from .web_action_protocol import action_schema, validate_action

OUTPUT_TOKENS = 128
MAX_TOKENIZER_RESPONSE_BYTES = 8 * 1024 * 1024


class TokenizerUnavailable(ValueError):
    """실제 모델의 길이를 확인하지 못해 생성 요청을 보내지 않았다."""


class TokenBudgetExceeded(ValueError):
    def __init__(self, count, maximum):
        super().__init__("WEB_ACTION_MODEL_CONTEXT_EXCEEDED")
        self.count = count
        self.maximum = maximum


def https_origin(value):
    """출처 표시는 승인 증명이 아니며 외부 주소를 요청하는 데 사용하지 않는다."""
    try:
        parsed = urlsplit(value)
        if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
                or parsed.path or parsed.query or parsed.fragment
                or parsed.hostname in {"localhost", "127.0.0.1", "::1"}
                or any(char.isspace() for char in value) or "\\" in value
                or not re.fullmatch(r"[A-Za-z0-9.:-]+", parsed.netloc)
                or parsed.port == 0):
            raise ValueError()
    except (TypeError, ValueError):
        raise ValueError("PAGE_ORIGIN_INVALID") from None
    return value


@dataclass(frozen=True)
class Backend:
    endpoint: str
    model: str
    model_ref: str


def validated_backend(endpoint, model, model_ref):
    endpoint = local_endpoint(endpoint)
    if any(not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,200}", value) for value in (model, model_ref)):
        raise ValueError("MODEL_NOT_CONFIGURED")
    return Backend(endpoint, model, model_ref)


def configured_material_backend():
    """단일·복수 자료 선택은 행동 모델의 override나 서식 설정을 따르지 않는다."""
    return validated_backend(*(os.environ.get(key, "") for key in (
        "MATERIAL_MATCH_ENDPOINT", "MATERIAL_MATCH_MODEL", "MATERIAL_MATCH_MODEL_REF")))


def configured_backend():
    # 모델을 새로 띄우거나 기본 체크포인트를 바꾸지 않는다. HTTP 요청은 경로를 선택하지 못한다.
    override = tuple(os.environ.get(key, "") for key in (
        "WEB_ACTION_MODEL_ENDPOINT", "WEB_ACTION_MODEL", "WEB_ACTION_MODEL_REF"))
    if any(override):
        if not all(override):
            raise ValueError("MODEL_NOT_CONFIGURED")
        backend = validated_backend(*override)
    else:
        backend = configured_material_backend()
    configured_format(backend.model_ref)
    return backend


async def check_token_budget(client, backend, body, output_tokens=OUTPUT_TOKENS):
    """동일 서버·대화 서식의 실제 길이를 확인한다. 일부 입력을 자르지 않는다."""
    request = {key: body[key] for key in (
        "model", "messages", "chat_template_kwargs", "add_generation_prompt", "add_special_tokens")}
    request["return_token_strs"] = False
    try:
        async with asyncio.timeout(8):
            async with client.stream("POST", backend.endpoint.removesuffix("/v1") + "/tokenize",
                                     json=request) as response:
                if response.status_code != 200:
                    raise ValueError()
                raw = bytearray()
                async for chunk in response.aiter_bytes():
                    raw.extend(chunk)
                    if len(raw) > MAX_TOKENIZER_RESPONSE_BYTES:
                        raise ValueError()
        result = json.loads(raw)
        count, maximum = result["count"], result["max_model_len"]
        if type(count) is not int or count < 1 or type(maximum) is not int or maximum <= output_tokens:
            raise ValueError()
        tokens = result.get("tokens")
        if tokens is not None and (not isinstance(tokens, list) or len(tokens) != count
                                   or any(type(token) is not int or token < 0 for token in tokens)):
            raise ValueError()
    except (ValueError, TypeError, KeyError, httpx.HTTPError, TimeoutError):
        # 서버 응답이나 DOM을 오류 문자열에 포함하지 않는다.
        raise TokenizerUnavailable("WEB_ACTION_TOKENIZER_UNAVAILABLE") from None
    if count + output_tokens > maximum:
        raise TokenBudgetExceeded(count, maximum)


async def propose(client, backend, observation):
    observed = observation.observed()
    body = {"model": backend.model, "temperature": 0, "seed": 214, "max_tokens": OUTPUT_TOKENS,
            "add_generation_prompt": True, "add_special_tokens": False,
            "chat_template_kwargs": {"enable_thinking": False}, "messages": messages_for_model(backend.model_ref, observed),
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "web_action", "strict": True, "schema": action_schema(observed)}}}
    await check_token_budget(client, backend, body)
    async with client.stream("POST", backend.endpoint + "/chat/completions", json=body) as response:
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
    if not isinstance(choice, dict) or choice.get("finish_reason") != "stop":
        raise ValueError("INCOMPLETE_GENERATION")
    message = choice.get("message")
    if not isinstance(message, dict) or not isinstance(message.get("content"), str) or message.get("tool_calls"):
        raise ValueError("MODEL_RESPONSE_INVALID")
    return validate_action(json.loads(message["content"]), observed)
