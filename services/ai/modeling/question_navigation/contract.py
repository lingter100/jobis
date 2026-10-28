"""모델의 제안을 관찰 근거와 대조한다. 자유 코드나 임의 URL은 받지 않는다."""

import hashlib
import json
import re
from urllib.parse import urlsplit

VERSION = "application-question-eval.v1"
DENIED = re.compile(
    r"제출|저장|동의|삭제|탈퇴|로그아웃|지원\s*완료|submit|save|consent|delete|sign\s*out", re.IGNORECASE
)


def digest(value):
    return hashlib.sha256(
        json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def normalize(value):
    return " ".join(value.split())


def validate_target(url, hosts):
    p = urlsplit(url)
    if p.scheme != "https" or p.hostname not in hosts or p.username or p.password or p.port not in (None, 443):
        raise ValueError("TARGET_NOT_ALLOWED")
    return url


def validate_action(action, observation):
    if set(action) != {"action", "element_id", "reason"}:
        raise ValueError("ACTION_SCHEMA_INVALID")
    kind = action["action"]
    if kind not in {"click", "extract", "needs_auth", "needs_condition", "blocked"}:
        raise ValueError("ACTION_NOT_ALLOWED")
    if kind != "click":
        if action["element_id"] is not None:
            raise ValueError("UNEXPECTED_ELEMENT")
        return action
    if type(action["element_id"]) is not int:
        raise ValueError("ELEMENT_INVALID")
    element = next((e for e in observation["elements"] if e["id"] == action["element_id"]), None)
    if not element:
        raise ValueError("ELEMENT_NOT_ACTIONABLE")
    native = element["tag"] in {"a", "button"}
    # 일부 지원 플랫폼은 링크/버튼 대신 pointer div를 사용한다.
    # 실행 권한이 아니라 관찰된 후보의 제안 검증이며 실제 클릭은 별도 검토한다.
    custom = element["tag"] in {"div", "span"} and element.get("cursor") == "pointer"
    if not (native or custom) or element.get("type") == "submit":
        raise ValueError("ELEMENT_NOT_ACTIONABLE")
    if DENIED.search(element.get("label", "")):
        raise ValueError("WRITE_ACTION_BLOCKED")
    return action


def validate_extraction(result, observation):
    if set(result) != {"status", "questions"} or result["status"] not in {
        "observed",
        "needs_auth",
        "needs_condition",
        "blocked",
    }:
        raise ValueError("EXTRACTION_SCHEMA_INVALID")
    if not isinstance(result["questions"], list) or len(result["questions"]) > 50:
        raise ValueError("QUESTION_COUNT_INVALID")
    if result["status"] != "observed" and result["questions"]:
        raise ValueError("UNOBSERVED_QUESTIONS")
    source = normalize(observation["text"])
    seen = set()
    for q in result["questions"]:
        if set(q) != {"text", "max_length", "length_unit", "required", "evidence"}:
            raise ValueError("QUESTION_SCHEMA_INVALID")
        if not isinstance(q["text"], str) or not normalize(q["text"]) or normalize(q["text"]) in seen:
            raise ValueError("QUESTION_EMPTY_OR_DUPLICATE")
        seen.add(normalize(q["text"]))
        if (
            not isinstance(q["evidence"], str)
            or normalize(q["text"]) not in normalize(q["evidence"])
            or normalize(q["evidence"]) not in source
        ):
            raise ValueError("QUESTION_NOT_GROUNDED")
        if q["max_length"] is not None and (type(q["max_length"]) is not int or not 0 < q["max_length"] <= 1_000_000):
            raise ValueError("LENGTH_INVALID")
        if q["length_unit"] not in {None, "character", "byte", "word", "utf16_code_unit"}:
            raise ValueError("UNIT_INVALID")
        if q["required"] is not None and type(q["required"]) is not bool:
            raise ValueError("REQUIRED_INVALID")
    # 근거 인용 일치는 사실 정확도·누락 없음의 증명이 아니다. 정답 대조는 별도 수행한다.
    return result
