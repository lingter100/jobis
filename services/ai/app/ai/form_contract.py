"""실제 양식 관찰을 소비하는 내부 계약. 중앙 HTTP/DB 또는 runner 규격이 아니다."""

from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from .intake_contract import Digest, Document, Identifier, Strict, aware_time, canonical_sha256

Refs = Annotated[list[Identifier], Field(max_length=32)]
State = Literal["known", "not_stated", "unknown", "conflicting"]


def unique(values):
    if len(values) != len(set(values)):
        raise ValueError("참조 중복")
    return values


class ApplicationRef(Strict):
    application_ref: Identifier
    owner_id: Identifier
    posting_ref: Identifier
    position_ref: Identifier
    branch_ref: Identifier


class FormContext(Strict):
    """인증·관찰 검수·현재 저장소 조회를 마친 서버가 공급한다. 요청 본문 복사 금지."""

    principal_id: Identifier
    application_ref: Identifier
    posting_ref: Identifier
    position_ref: Identifier
    branch_ref: Identifier
    current_form_revision: Identifier | None
    current_form_sha256: Digest | None
    observation_accepted: bool
    coverage_verified: bool
    verified_evidence_refs: Annotated[list[Identifier], Field(max_length=2048)]
    verified_field_refs: Annotated[list[Identifier], Field(max_length=256)]

    _unique_refs = field_validator("verified_evidence_refs")(unique)
    _unique_fields = field_validator("verified_field_refs")(unique)

    @model_validator(mode="after")
    def current_version_pair(self):
        if (self.current_form_revision is None) != (self.current_form_sha256 is None):
            raise ValueError("현재 양식 revision과 해시는 함께 필요하다")
        return self


class Rule(Strict):
    state: State
    value: bool | None
    evidence_refs: Refs

    _unique_refs = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def value_state(self):
        if (self.state == "known") != (self.value is not None):
            raise ValueError("known만 값을 가진다")
        if self.state == "known" and not self.evidence_refs:
            raise ValueError("known에는 근거가 필요하다")
        return self


class LengthRule(Strict):
    state: Literal["specified", "unlimited", "not_stated", "unknown", "conflicting"]
    min_length: Annotated[int, Field(ge=0, le=1_000_000)] | None
    max_length: Annotated[int, Field(ge=0, le=1_000_000)] | None
    unit: Literal["characters", "bytes", "words"] | None
    count_spaces: bool | None
    encoding: Identifier | None
    # 사이트의 계산 정의를 보존한다. 이 모듈은 답변 분량을 계산하지 않는다.
    counting_rule: Identifier | None
    evidence_refs: Refs

    _unique_refs = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def consistent_limits(self):
        values = (self.min_length, self.max_length, self.unit, self.count_spaces, self.encoding, self.counting_rule)
        if self.state != "specified" and any(v is not None for v in values):
            raise ValueError("미지정·무제한은 제한값을 생성하지 않는다")
        if self.state in {"specified", "unlimited"} and not self.evidence_refs:
            raise ValueError("확인한 제한에는 근거가 필요하다")
        if self.state == "specified" and self.min_length is None and self.max_length is None:
            raise ValueError("specified에는 하나 이상의 제한이 필요하다")
        if self.min_length is not None and self.max_length is not None and self.min_length > self.max_length:
            raise ValueError("최소 분량이 최대 분량보다 크다")
        return self


class AttachmentRule(Strict):
    state: State
    extensions: Annotated[list[Identifier], Field(max_length=32)] | None
    max_bytes: Annotated[int, Field(ge=0, le=1_000_000_000)] | None
    evidence_refs: Refs

    _unique_refs = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def consistent_attachment(self):
        if self.state != "known" and (self.extensions is not None or self.max_bytes is not None):
            raise ValueError("미확인 첨부 조건은 null")
        if self.state == "known" and not self.evidence_refs:
            raise ValueError("확인한 첨부 조건에는 근거가 필요하다")
        if self.extensions is not None:
            unique(self.extensions)
        return self


class Evidence(Strict):
    evidence_ref: Identifier
    document_id: Identifier
    start: Annotated[int, Field(ge=0)]
    end: Annotated[int, Field(gt=0)]
    quote: Annotated[str, Field(min_length=1, max_length=8000)]


class FormField(Strict):
    field_ref: Identifier
    kind: Literal["essay", "profile", "attachment", "consent", "other"]
    label: Annotated[str, Field(min_length=1, max_length=8000)]
    evidence_refs: Refs
    # false는 이 선택 직무·분기에서 제외된다는 명시 관찰이며 미확인과 다르다.
    applies: Rule
    required: Rule
    length: LengthRule | None
    attachment: AttachmentRule | None

    _unique_refs = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def rules_match_kind(self):
        if not self.label.strip() or not self.evidence_refs:
            raise ValueError("필드에는 표시명과 근거가 필요하다")
        if (self.kind == "essay") != (self.length is not None):
            raise ValueError("서술 문항만 length를 가진다")
        if (self.kind == "attachment") != (self.attachment is not None):
            raise ValueError("첨부 필드만 attachment를 가진다")
        return self


class FormSnapshot(Strict):
    form_revision: Identifier
    content_sha256: Digest
    posting_ref: Identifier
    position_ref: Identifier
    branch_ref: Identifier
    scope: Literal["posting", "application_form"]
    visibility: Literal["public", "private"]
    owner_id: Identifier | None
    observed_at: str
    access: Literal["readable", "requires_auth", "blocked", "unreadable"]
    completeness: Literal["complete", "partial"]
    unread_reasons: Annotated[list[Identifier], Field(max_length=32)]
    documents: Annotated[list[Document], Field(max_length=32)]
    evidence: Annotated[list[Evidence], Field(max_length=2048)]
    fields: Annotated[list[FormField], Field(max_length=256)]

    @field_validator("observed_at")
    @classmethod
    def timezone_required(cls, value):
        aware_time(value)
        return value

    @model_validator(mode="after")
    def references(self):
        if (self.visibility == "private") != (self.owner_id is not None):
            raise ValueError("개인 관찰만 소유자를 가진다")
        if self.completeness == "complete" and (self.unread_reasons or self.access != "readable"):
            raise ValueError("접근·미읽은 범위가 남으면 complete가 아니다")
        unique([d.document_id for d in self.documents])
        unique([e.evidence_ref for e in self.evidence])
        unique([f.field_ref for f in self.fields])
        refs = {e.evidence_ref for e in self.evidence}
        documents = {d.document_id for d in self.documents}
        if any(e.document_id not in documents or e.end <= e.start for e in self.evidence):
            raise ValueError("근거 문서·구간 오류")
        for field in self.fields:
            rules = [field, field.applies, field.required, field.length, field.attachment]
            if any(rule is not None and not set(rule.evidence_refs) <= refs for rule in rules):
                raise ValueError("다른 양식의 근거 참조")
        if self.completeness == "complete" and not any(d.text.strip() for d in self.documents):
            raise ValueError("빈 문항 확인에도 실제 관찰 문서가 필요하다")
        return self


class DraftBinding(Strict):
    draft_ref: Identifier
    form_revision: Identifier
    form_sha256: Digest
    field_ref: Identifier


class FormRequest(Strict):
    contract_version: Literal["form-preflight.v1"]
    application: ApplicationRef
    snapshot: FormSnapshot | None
    draft_bindings: Annotated[list[DraftBinding], Field(max_length=256)]

    @model_validator(mode="after")
    def unique_drafts(self):
        unique([d.draft_ref for d in self.draft_bindings])
        return self


def form_sha256(snapshot: dict) -> str:
    """본 계약 snapshot 전체(자기 해시 제외). collection의 snapshot/input 해시와 다르다."""
    return canonical_sha256(
        {
            "contract_version": "form-preflight.v1",
            "snapshot": {k: v for k, v in snapshot.items() if k != "content_sha256"},
        }
    )
