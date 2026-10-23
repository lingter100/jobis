"""collection.v1에 연결할 오프라인 payload. 서비스 게시·정답 승인은 별도다."""

import hashlib
import json
from typing import Generic, Literal, TypeVar

from pydantic import BaseModel, ConfigDict, model_validator

SCHEMA_VERSION = "posting-extract.v2"
T = TypeVar("T")


def fingerprint(value) -> str:
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Fact(StrictModel, Generic[T]):
    value: T | None
    state: Literal["known", "not_stated", "unknown", "conflicting", "not_applicable"]
    evidence_ids: list[str]

    @model_validator(mode="after")
    def consistent(self):
        if self.state == "known" and (self.value is None or not self.evidence_ids):
            raise ValueError("known에는 값과 근거가 필요하다")
        if self.state == "known" and isinstance(self.value, str) and not self.value.strip():
            raise ValueError("known에는 빈 문자열을 사용할 수 없다")
        if any(not key.strip() for key in self.evidence_ids):
            raise ValueError("빈 근거 ID를 사용할 수 없다")
        if self.state != "known" and self.value is not None:
            raise ValueError("미상·충돌 값을 추정해서 채우지 않는다")
        if self.state == "conflicting" and len(set(self.evidence_ids)) < 2:
            raise ValueError("conflicting에는 상충하는 근거 둘이 필요하다")
        return self


class Evidence(StrictModel):
    id: str
    kind: Literal["text", "image"]
    document_id: str
    start: int | None
    end: int | None
    quote: str
    # 이미지 좌표는 입력 타일의 픽셀 기준. 자동 검사로 글자 의미까지 검증되지는 않는다.
    box: list[int] | None


class Question(StrictModel):
    item_ref: str
    order: Fact[int]
    text: Fact[str]
    required: Fact[bool]
    min_length: Fact[int]
    max_length: Fact[int]
    length_unit: Fact[Literal["character", "byte", "word"]]
    count_spaces: Fact[bool]
    applies_to: Fact[str]

    @model_validator(mode="after")
    def limits(self):
        for field in (self.order, self.min_length, self.max_length):
            if field.value is not None and field.value < 0:
                raise ValueError("순서·길이는 음수일 수 없다")
        if (
            self.min_length.value is not None
            and self.max_length.value is not None
            and self.min_length.value > self.max_length.value
        ):
            raise ValueError("최소 길이가 최대 길이보다 크다")
        return self


class Questions(StrictModel):
    status: Literal["complete", "none_confirmed", "partial", "requires_auth", "unreadable"]
    scope: Literal["posting", "public_application_form", "authenticated_application_form"]
    items: list[Question]


class Job(StrictModel):
    name: Fact[str]
    career_level: Fact[Literal["신입", "경력", "신입·경력", "무관"]]
    employment_type: Fact[str]
    location: Fact[str]
    headcount: Fact[int]
    requirements: list[Fact[str]]
    preferred: list[Fact[str]]


class DateFact(StrictModel):
    raw: Fact[str]
    # 원문 날짜를 보존한다. 정규화·시간대 추정은 이 라벨러가 하지 않는다.
    precision: Literal["datetime", "date", "rolling", "until_filled", "unknown"]
    timezone: Fact[str]


class Extraction(StrictModel):
    schema_version: Literal["posting-extract.v2"]
    title: Fact[str]
    company_name: Fact[str]
    company_type: Fact[str]
    jobs: list[Job]
    start: DateFact
    end: DateFact
    application_url: Fact[str]
    questions: Questions
    evidence: list[Evidence]
    issues: list[str]


def validate_label(raw: str, item: dict, finish_reason: str) -> dict:
    """형식·근거 위치 검증만 수행. 성공해도 candidate이며 human gold가 아니다."""
    if finish_reason != "stop":
        raise ValueError(f"incomplete_generation:{finish_reason}")
    label = Extraction.model_validate_json(raw).model_dump()
    documents = {d["id"]: d for d in item["documents"]}
    images = {d["id"]: d for d in item.get("images", [])}
    evidence = {}
    for entry in label["evidence"]:
        if not entry["id"].strip() or not entry["document_id"].strip() or not entry["quote"].strip():
            raise ValueError("empty_evidence_identifier_or_quote")
        if entry["id"] in evidence:
            raise ValueError("duplicate_evidence_id")
        evidence[entry["id"]] = entry
        if entry["kind"] == "text":
            doc = documents.get(entry["document_id"])
            start, end = entry["start"], entry["end"]
            if (
                not doc
                or start is None
                or end is None
                or not 0 <= start < end <= len(doc["text"])
                or doc["text"][start:end] != entry["quote"]
                or entry["box"] is not None
            ):
                raise ValueError("invalid_text_evidence")
        else:
            image = images.get(entry["document_id"])
            box = entry["box"]
            if not image or not box or len(box) != 4 or not entry["quote"]:
                raise ValueError("invalid_image_evidence")
            x1, y1, x2, y2 = box
            if not (0 <= x1 < x2 <= image["width"] and 0 <= y1 < y2 <= image["height"]):
                raise ValueError("invalid_image_box")
            if entry["start"] is not None or entry["end"] is not None:
                raise ValueError("image_evidence_has_text_offsets")

    def check_facts(node):
        if isinstance(node, list):
            for child in node:
                check_facts(child)
        elif isinstance(node, dict):
            if "evidence_ids" in node:
                if any(key not in evidence for key in node["evidence_ids"]):
                    raise ValueError("unknown_evidence_id")
                if node["state"] == "not_stated" and item["coverage"] != "complete":
                    raise ValueError("unread_is_not_not_stated")
            for child in node.values():
                check_facts(child)

    check_facts(label)
    questions = label["questions"]
    if questions["scope"] != item["scope"]:
        raise ValueError("scope_mismatch")
    if questions["status"] in {"complete", "none_confirmed"}:
        if item["coverage"] != "complete":
            raise ValueError("incomplete_input_cannot_confirm_questions")
        if questions["status"] == "none_confirmed" and (questions["items"] or item["scope"] == "posting"):
            raise ValueError("posting_absence_is_not_form_absence")
    if questions["status"] == "complete" and not questions["items"]:
        raise ValueError("empty_complete_questions")
    refs = [q["item_ref"] for q in questions["items"]]
    if len(refs) != len(set(refs)):
        raise ValueError("duplicate_question_ref")
    return label


def candidate_review_reasons(label: dict) -> list[str]:
    """validate_label 통과 후에만 사용. 최소 내용 존재 검사이며 의미 정확도 검사가 아니다."""
    if not label["jobs"]:
        return ["empty_jobs"]

    def has_known(node):
        if isinstance(node, list):
            return any(has_known(child) for child in node)
        if isinstance(node, dict):
            if "evidence_ids" in node:
                return node["state"] == "known"
            return any(has_known(child) for child in node.values())
        return False

    return [f"jobs[{index}]:no_known_facts" for index, job in enumerate(label["jobs"]) if not has_known(job)]
