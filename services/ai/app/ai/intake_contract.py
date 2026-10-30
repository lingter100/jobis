"""수집 서비스가 제공할 신뢰 경계. 교사 생성 스키마나 GPU 모듈을 가져오지 않는다."""

import hashlib
import json
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Identifier = Annotated[str, Field(min_length=1, max_length=200, pattern=r"^\S(?:.*\S)?$")]
Digest = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Revision = Annotated[str, Field(pattern=r"^[0-9a-f]{40}$")]
Groups = Literal["company", "title", "positions", "schedule", "apply_link", "questions"]


def canonical_sha256(value: object) -> str:
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return text_sha256(raw)


def text_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def aware_time(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError("시간대가 필요하다")
    return parsed


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Document(Strict):
    document_id: Identifier
    text: Annotated[str, Field(max_length=200_000)]
    sha256: Digest


class Link(Strict):
    link_id: Identifier
    document_id: Identifier
    href: Annotated[str, Field(min_length=1, max_length=4096)]
    purpose: Literal["application", "other"]
    allowed: bool

    @field_validator("href")
    @classmethod
    def observed_url(cls, value):
        parsed = urlsplit(value)
        if (
            parsed.scheme not in {"https", "http"}
            or not parsed.hostname
            or parsed.username
            or parsed.password
            or any(c.isspace() or ord(c) < 32 for c in value)
        ):
            raise ValueError("관찰한 HTTP(S) URL만 허용한다")
        return value


class Image(Strict):
    image_id: Identifier
    sha256: Digest


class Snapshot(Strict):
    snapshot_id: Identifier
    content_sha256: Digest
    normalizer_version: Identifier
    observed_at: str
    scope: Literal["posting", "public_application_form"]
    completeness: Literal["complete", "partial", "unreadable"]
    documents: Annotated[list[Document], Field(max_length=32)]
    links: Annotated[list[Link], Field(max_length=256)]
    observed_attributes: Annotated[list[dict], Field(max_length=256)]
    unread_reasons: Annotated[list[Identifier], Field(max_length=32)]
    images: Annotated[list[Image], Field(max_length=64)]

    @field_validator("observed_at")
    @classmethod
    def timezone_required(cls, value):
        aware_time(value)
        return value

    @model_validator(mode="after")
    def unique_ids(self):
        for rows, field in [(self.documents, "document_id"), (self.links, "link_id"), (self.images, "image_id")]:
            ids = [getattr(row, field) for row in rows]
            if len(ids) != len(set(ids)):
                raise ValueError("관찰 ID 중복")
        documents = {d.document_id for d in self.documents}
        if any(link.document_id not in documents for link in self.links):
            raise ValueError("링크의 원문 문서가 없다")
        if not self.documents and not self.images:
            raise ValueError("입력 원문이 없다")
        if self.completeness == "complete" and self.unread_reasons:
            raise ValueError("미읽은 구간이 있으면 complete가 아니다")
        return self


class Artifact(Strict):
    schema_version: Literal["posting-extract.v3", "posting-extract.v4"]
    prompt_version: Identifier
    model_id: Identifier
    # 서버의 예전 결과에 없는 값은 추측하지 않고 불완전한 provenance로 보존한다.
    code_revision: Revision | None
    model_revision: Revision | None
    prompt_sha256: Digest | None
    schema_sha256: Digest | None
    config_sha256: Digest | None


class IntakeRequest(Strict):
    request_id: Identifier
    source_id: Identifier
    posting_ref: Identifier
    position_ref: Identifier | None
    visibility: Literal["public"]
    snapshot: Snapshot
    current_snapshot_id: Identifier
    current_content_sha256: Digest
    expected_artifact: Artifact
    requested_fields: Annotated[list[Groups], Field(min_length=1, max_length=6)]
    state: Literal["active", "cancelled", "expired"]
    deadline_at: str | None

    @field_validator("deadline_at")
    @classmethod
    def deadline_timezone(cls, value):
        if value is not None:
            aware_time(value)
        return value

    @field_validator("requested_fields")
    @classmethod
    def unique_fields(cls, value):
        if len(value) != len(set(value)):
            raise ValueError("요청 필드 중복")
        return value


class Receipt(Strict):
    """실행기가 별도 보존한 기록. 모델 답을 보고 사후 생성하면 증거가 되지 않는다."""

    receipt_version: Literal["posting-intake.v1"]
    request_id: Identifier
    run_id: Identifier
    input_sha256: Digest
    raw_sha256: Digest
    label_sha256: Digest
    artifact: Artifact


def snapshot_sha256(snapshot: dict) -> str:
    """기존 collection.v1의 관찰 내용 해시. 이미지·정규화 버전은 input_sha256에 추가 결합한다."""
    return canonical_sha256(
        {
            key: snapshot[key]
            for key in (
                "documents",
                "links",
                "observed_attributes",
                "scope",
                "completeness",
                "unread_reasons",
            )
        }
    )


def input_sha256(request: IntakeRequest) -> str:
    snapshot = request.snapshot
    return canonical_sha256(
        {
            "source_id": request.source_id,
            "posting_ref": request.posting_ref,
            "position_ref": request.position_ref,
            "snapshot_id": snapshot.snapshot_id,
            "content_sha256": snapshot.content_sha256,
            "normalizer_version": snapshot.normalizer_version,
            "observed_at": snapshot.observed_at,
            "images": [image.model_dump() for image in snapshot.images],
            "visibility": request.visibility,
        }
    )
