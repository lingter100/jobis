"""의미 모델은 자료 하나 또는 없음만 선택한다. 실행 권한과 동작은 반환하지 않는다."""

import hashlib
import json
import time
from urllib.request import Request, urlopen

from app.ai.material_selection_protocol import (
    NONE,
    PROMPT,
    messages,
    selection_schema,
    validate_selection,
)
from modeling.question_navigation.inference import local_endpoint

__all__ = ["NONE", "PROMPT", "SemanticMatcher", "eligible_candidates", "messages", "selection_schema", "validate_selection"]


def eligible_candidates(field, catalog):
    """기계적으로 확인되는 타입/분량/첨부 제약은 모델 전에 검사한다."""
    kind = "file" if field["kind"] == "file" else "answer" if field["kind"] in {"textarea", "editor"} else "profile"
    result = []
    for item in catalog:
        if item["kind"] != kind:
            continue
        if kind != "file":
            limit = field.get("max_length")
            if limit is not None and (item.get("utf16_units") is None or item["utf16_units"] > limit):
                continue
        elif field.get("accept"):
            mime = item.get("media_type") or ""
            accepts = [x.strip().lower() for x in field["accept"].split(",")]
            if not any(x == mime or x.endswith("/*") and mime.startswith(x[:-1]) for x in accepts):
                # 확장자만 주어진 입력은 현재 이 계약으로 판단할 수 없어 보류한다.
                continue
        result.append(item)
    return result


class SemanticMatcher:
    def __init__(self, endpoint, model):
        self.endpoint, self.model = local_endpoint(endpoint), model
        self.calls = []

    def select(self, field, candidates):
        body = {"model": self.model, "temperature": 0, "seed": 214, "max_tokens": 128,
                "chat_template_kwargs": {"enable_thinking": False}, "messages": messages(field, candidates),
                "response_format": {"type": "json_schema", "json_schema": {
                    "name": "material_selection", "strict": True, "schema": selection_schema(candidates)}}}
        start = time.perf_counter()
        with urlopen(Request(self.endpoint + "/chat/completions", data=json.dumps(body).encode(),
                             headers={"Content-Type": "application/json"}), timeout=150) as response:
            result = json.load(response)
        self.calls.append({"client_seconds": time.perf_counter()-start,
                           "server_seconds": result.get("_jobis_server_wall_seconds"), "usage": result.get("usage"),
                           "request_sha256": hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest(),
                           "choices": result.get("choices")})
        choice = result["choices"][0]
        if choice["finish_reason"] != "stop":
            raise ValueError("INCOMPLETE_GENERATION")
        return validate_selection(json.loads(choice["message"]["content"]), candidates)
