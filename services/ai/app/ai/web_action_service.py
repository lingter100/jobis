"""기존 자체 모델에서 제한된 행동 제안을 얻는다. 브라우저·자료·DB에는 접근하지 않는다."""

import json
import os
import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from .material_match_router import local_endpoint
from .web_action_protocol import action_schema, messages, validate_action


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


def configured_backend():
    # 모델을 새로 띄우거나 기본 체크포인트를 바꾸지 않는다.
    endpoint = local_endpoint(os.environ.get("MATERIAL_MATCH_ENDPOINT", ""))
    model = os.environ.get("MATERIAL_MATCH_MODEL", "")
    model_ref = os.environ.get("MATERIAL_MATCH_MODEL_REF", "")
    if any(not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,200}", value) for value in (model, model_ref)):
        raise ValueError("MODEL_NOT_CONFIGURED")
    return Backend(endpoint, model, model_ref)


async def propose(client, backend, observation):
    observed = observation.observed()
    body = {"model": backend.model, "temperature": 0, "seed": 214, "max_tokens": 128,
            "chat_template_kwargs": {"enable_thinking": False}, "messages": messages(observed),
            "response_format": {"type": "json_schema", "json_schema": {
                "name": "web_action", "strict": True, "schema": action_schema()}}}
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
