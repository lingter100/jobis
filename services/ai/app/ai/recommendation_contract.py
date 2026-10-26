"""121번 내부 CPU 추천 계약. 중앙 ID·HTTP 인증 계약을 대신하지 않는다."""

from datetime import date
from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from .intake_contract import Digest, Identifier, Strict, aware_time

ConditionField = Literal["location", "employment_type", "job_category"]
State = Literal["known", "unknown", "not_stated", "conflicting"]
Values = Annotated[list[Identifier], Field(min_length=1, max_length=32)]
Refs = Annotated[list[Identifier], Field(max_length=64)]


def unique(values):
    if len(values) != len(set(values)):
        raise ValueError("중복 식별자")
    return values


class Condition(Strict):
    condition_id: Identifier
    field: ConditionField
    allowed_values: Values

    _unique_values = field_validator("allowed_values")(unique)


class Profile(Strict):
    owner_id: Identifier
    profile_id: Identifier
    revision: Identifier
    # 사용자가 저장한 명시 조건만 받는다. 경험 원문에서 조건을 추정하지 않는다.
    conditions: Annotated[list[Condition], Field(max_length=3)]

    @model_validator(mode="after")
    def unique_conditions(self):
        unique([c.condition_id for c in self.conditions])
        unique([c.field for c in self.conditions])
        return self


class RecommendationContext(Strict):
    """인증된 호출 계층이 읽은 값. 브라우저가 보낸 값을 그대로 전달하면 안 된다."""

    principal_id: Identifier
    profile_id: Identifier
    current_profile_revision: Identifier


class Fact(Strict):
    state: State
    evidence_refs: Refs
    semantic_verified: bool

    _unique_refs = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def verification_requires_evidence(self):
        if self.semantic_verified and (self.state != "known" or not self.evidence_refs):
            raise ValueError("확인된 사실에는 known과 근거가 필요하다")
        return self


class SetFact(Fact):
    values: Values | None
    # 일부 지역만 읽었다면 비일치를 확정할 수 없다.
    complete: bool

    @model_validator(mode="after")
    def values_match_state(self):
        if (self.state == "known") != (self.values is not None):
            raise ValueError("known만 값을 가진다")
        if self.values is not None:
            unique(self.values)
        if self.complete and self.state != "known":
            raise ValueError("미확인 집합을 완전하다고 표시할 수 없다")
        return self


class TimeFact(Fact):
    value: str | None
    precision: Literal["instant", "date"] | None

    @model_validator(mode="after")
    def exact_time(self):
        if self.state != "known":
            if self.value is not None or self.precision is not None:
                raise ValueError("미확인 시각은 null")
        elif self.value is None or self.precision is None:
            raise ValueError("known 시각에는 값과 정밀도가 필요하다")
        elif self.precision == "instant":
            aware_time(self.value)
        elif len(self.value) != 10:
            raise ValueError("날짜는 YYYY-MM-DD")
        elif date.fromisoformat(self.value).isoformat() != self.value:
            raise ValueError("주차 날짜 대신 YYYY-MM-DD가 필요하다")
        return self


class Candidate(Strict):
    candidate_id: Identifier
    posting_ref: Identifier
    position_ref: Identifier
    snapshot_id: Identifier
    current_snapshot_id: Identifier
    input_sha256: Digest
    current_input_sha256: Digest
    visibility: Literal["public", "private"]
    publication_state: Literal["approved", "pending", "withdrawn"]
    # 현재 저장소에서 읽은 공개 상태. 모델의 출력 상태와 다르다.
    availability: Literal["open", "closed", "unknown"]
    source_rank: Annotated[int, Field(ge=1, le=1_000_000)]
    evidence_refs: Refs
    facts: dict[ConditionField, SetFact]
    opens_at: TimeFact
    closes_at: TimeFact

    _unique_refs = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def evidence_belongs_to_candidate(self):
        refs = set(self.evidence_refs)
        for fact in [*self.facts.values(), self.opens_at, self.closes_at]:
            if not set(fact.evidence_refs) <= refs:
                raise ValueError("다른 공고의 근거 참조")
        return self


class RecommendationRequest(Strict):
    contract_version: Literal["recommendation-cpu.v1"]
    profile: Profile
    retrieval_method: Literal["bm25", "vector", "hybrid"]
    candidates: Annotated[list[Candidate], Field(max_length=1000)]
    limit: Annotated[int, Field(ge=1, le=100)]

    @model_validator(mode="after")
    def unique_candidates(self):
        unique([c.candidate_id for c in self.candidates])
        unique([c.source_rank for c in self.candidates])
        # 같은 직무의 서로 다른 버전을 한 번에 순위에 올리지 않는다.
        unique([(c.posting_ref, c.position_ref) for c in self.candidates])
        return self
