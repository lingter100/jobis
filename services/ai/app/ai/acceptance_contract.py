"""118번 서비스 평가 소비 계약. 모델 출력 채점·실행이나 원문 보관은 하지 않는다."""

from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from .intake_contract import Artifact, Digest, Identifier, Strict, aware_time

Count = Annotated[int, Field(ge=0, le=1_000_000)]
Positive = Annotated[float, Field(gt=0, allow_inf_nan=False)]
Nonnegative = Annotated[float, Field(ge=0, allow_inf_nan=False)]
CoreField = Literal["company", "position", "experience", "employment_type", "location", "schedule"]
CORE_FIELDS = ("company", "position", "experience", "employment_type", "location", "schedule")
Stratum = Literal[
    "explicit_length_constraint",
    "not_stated_constraint",
    "confirmed_no_questions_in_scope",
    "partial_or_auth_required",
    "conflict_or_change",
    "multiple_positions_or_branches",
]


class AssignedDocument(Strict):
    document_id: Identifier
    group_id: Identifier
    source_family: Identifier
    audience: Literal["primary_it", "auxiliary"]
    strata: Annotated[list[Stratum], Field(max_length=6)]
    expected_questions: Count
    expected_constraints: Count
    readable_eligible: bool

    @field_validator("strata")
    @classmethod
    def unique_strata(cls, value):
        if len(value) != len(set(value)):
            raise ValueError("평가 유형 중복")
        return value

    @model_validator(mode="after")
    def empty_question_stratum(self):
        if "confirmed_no_questions_in_scope" in self.strata and self.expected_questions:
            raise ValueError("문항 없음 유형에 정답 문항이 있다")
        return self


class Judgement(Strict):
    document_id: Identifier
    outcome: Literal["ok", "failed", "truncated", "cancelled"]
    fields_correct: Annotated[list[CoreField], Field(max_length=6)]
    question_tp: Count
    question_fp: Count
    constraints_correct: Count
    evidence_valid: Count
    evidence_total: Count
    critical_errors: Count | None
    validated: bool

    @model_validator(mode="after")
    def consistent(self):
        if len(self.fields_correct) != len(set(self.fields_correct)):
            raise ValueError("필드 중복")
        if self.evidence_valid > self.evidence_total:
            raise ValueError("근거 분자 초과")
        if self.outcome != "ok" and self.validated:
            raise ValueError("실패 결과를 검증 성공으로 표시할 수 없다")
        return self


class RuntimeMeasurement(Strict):
    hardware_id: Identifier
    phase: Literal["cold", "warm"]
    timing_scope: Literal["end_to_end", "model_only"]
    concurrency: Annotated[int, Field(ge=1, le=1024)]
    batch_size: Annotated[int, Field(ge=1, le=1024)]
    wall_seconds: Positive
    # batch 시간/건수를 여기에 복사하지 않는다. 요청별 시작~종료/실패 실측만 받는다.
    document_seconds: Annotated[dict[Identifier, Nonnegative], Field(max_length=2000)] | None
    memory_scope: Literal["board_used", "process_used", "torch_allocated", "torch_reserved"]
    peak_mib: Nonnegative
    memory_sample_interval_seconds: Positive | None


class Assessment(Strict):
    assessment_version: Literal["posting-acceptance.v1"]
    evaluation_id: Identifier
    data_kind: Literal["real", "synthetic"]
    reference_kind: Literal["independent_blind_human", "teacher_assisted", "agent", "teacher"]
    split: Literal["development", "frozen_test", "temporal_test"]
    artifact: Artifact
    dataset_sha256: Digest
    split_sha256: Digest
    reference_sha256: Digest
    assessment_started_at: str
    candidate_frozen_at: str | None
    dataset_frozen_at: str | None
    reference_frozen_at: str | None
    test_used_for_tuning: bool
    usage_permission: Literal["confirmed", "unknown", "denied"]
    leakage_check: Literal["checked_clean", "unknown", "detected"]
    assigned: Annotated[list[AssignedDocument], Field(max_length=2000)]
    results: Annotated[list[Judgement], Field(max_length=2000)]
    runtime: RuntimeMeasurement | None

    @field_validator("assessment_started_at", "candidate_frozen_at", "dataset_frozen_at", "reference_frozen_at")
    @classmethod
    def time_with_zone(cls, value):
        if value is not None:
            aware_time(value)
        return value

    @model_validator(mode="after")
    def consistent_ids(self):
        assigned = {row.document_id: row for row in self.assigned}
        results = {row.document_id: row for row in self.results}
        if len(assigned) != len(self.assigned) or len(results) != len(self.results):
            raise ValueError("배정/결과 ID 중복")
        if set(results) - set(assigned):
            raise ValueError("배정되지 않은 결과")
        for row in self.results:
            expected = assigned[row.document_id]
            if row.question_tp > expected.expected_questions or row.constraints_correct > expected.expected_constraints:
                raise ValueError("정답 수보다 큰 정답 일치 건수")
        if self.runtime and self.runtime.document_seconds is not None:
            if set(self.runtime.document_seconds) - set(assigned):
                raise ValueError("배정되지 않은 시간 측정")
            if any(seconds > self.runtime.wall_seconds for seconds in self.runtime.document_seconds.values()):
                raise ValueError("전체 관찰 시간보다 긴 요청 지연")
        return self
