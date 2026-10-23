"""기존 정책 일부와 외부 채점 결과를 대조한다. 모델 채택·학습·게시는 승인하지 않는다."""

from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from .acceptance_contract import Assessment, Nonnegative, Positive, Stratum
from .acceptance_metrics import summarize
from .intake_contract import Identifier, Strict, aware_time, canonical_sha256

Fraction = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]


class Thresholds(Strict):
    field_macro_exact_match_min: Fraction
    question_precision_min: Fraction
    question_recall_min: Fraction
    explicit_constraint_exact_match_min: Fraction
    structural_evidence_validity_min: Fraction
    observed_critical_false_publications_max: Literal[0]
    validated_fraction_of_readable_eligible_min: Fraction


class RuntimeBudget(Strict):
    hardware_id: Identifier
    phase: Literal["cold", "warm"]
    concurrency: Annotated[int, Field(ge=1, le=1024)]
    batch_size: Annotated[int, Field(ge=1, le=1024)]
    memory_scope: Literal["board_used", "process_used", "torch_allocated", "torch_reserved"]
    p95_seconds_max: Positive
    successful_documents_per_minute_min: Nonnegative
    peak_mib_max: Positive


class AcceptancePolicy(Strict):
    policy_id: Identifier
    status: Literal["proposal_not_frozen", "frozen"]
    frozen_at: str | None
    frozen_documents_min: Annotated[int, Field(ge=1, le=2000)]
    temporal_documents_min: Annotated[int, Field(ge=1, le=2000)]
    frozen_strata_min: dict[Stratum, Annotated[int, Field(ge=1, le=2000)]]
    quality: Thresholds
    runtime: RuntimeBudget | None

    @field_validator("frozen_at")
    @classmethod
    def time_with_zone(cls, value):
        if value is not None:
            aware_time(value)
        return value

    @model_validator(mode="after")
    def freeze_consistency(self):
        if (self.status == "frozen") != (self.frozen_at is not None):
            raise ValueError("정책 동결 상태와 시각 불일치")
        return self


def collection_policy(value: dict) -> AcceptancePolicy:
    """기존 collection 정책에서 지원하는 부분만 읽는다. 원본 정책은 수정하지 않는다."""
    targets = value["dataset_targets_not_acquired"]
    quality = value["quality_gate_proposals"]
    return AcceptancePolicy.model_validate(
        {
            "policy_id": value["policy_id"],
            "status": value["status"],
            "frozen_at": value.get("frozen_at"),
            "frozen_documents_min": targets["frozen_extraction_test_documents"],
            "temporal_documents_min": targets["temporal_test_documents"],
            "frozen_strata_min": value["test_strata_minimum_documents_nonexclusive"],
            "quality": {key: quality[key] for key in Thresholds.model_fields},
            "runtime": value.get("runtime_acceptance"),
        }
    )


def assess(assessment: Assessment, policy: AcceptancePolicy) -> dict:
    metrics = summarize(assessment)
    overall, gates = metrics["overall"], []

    def check(key, passed, observed, required, *, missing=False):
        gates.append(
            {
                "key": key,
                "status": "not_evaluable" if missing else ("pass" if passed else "fail"),
                "observed": observed,
                "required": required,
            }
        )

    def minimum(key, value, limit):
        check(key, value is not None and value >= limit, value, limit, missing=value is None)

    def maximum(key, value, limit):
        check(key, value is not None and value <= limit, value, limit, missing=value is None)

    check(
        "real_data",
        assessment.data_kind == "real",
        assessment.data_kind,
        "real",
        missing=assessment.data_kind != "real",
    )
    check(
        "independent_reference",
        assessment.reference_kind == "independent_blind_human",
        assessment.reference_kind,
        "independent_blind_human",
        missing=assessment.reference_kind != "independent_blind_human",
    )
    check(
        "test_split",
        assessment.split != "development",
        assessment.split,
        "frozen_test or temporal_test",
        missing=assessment.split == "development",
    )
    check(
        "usage_permission",
        assessment.usage_permission == "confirmed",
        assessment.usage_permission,
        "confirmed",
        missing=assessment.usage_permission == "unknown",
    )
    check(
        "leakage_check",
        assessment.leakage_check == "checked_clean",
        assessment.leakage_check,
        "checked_clean",
        missing=assessment.leakage_check == "unknown",
    )
    check("test_not_used_for_tuning", not assessment.test_used_for_tuning, assessment.test_used_for_tuning, False)
    for name, timestamp in {
        "policy": policy.frozen_at,
        "candidate": assessment.candidate_frozen_at,
        "dataset": assessment.dataset_frozen_at,
        "reference": assessment.reference_frozen_at,
    }.items():
        check(
            name + "_frozen_before_test",
            timestamp is not None and aware_time(timestamp) < aware_time(assessment.assessment_started_at),
            timestamp,
            "before " + assessment.assessment_started_at,
            missing=timestamp is None,
        )
    missing_artifact = [key for key, value in assessment.artifact.model_dump().items() if value is None]
    check("artifact_versions", not missing_artifact, missing_artifact, [], missing=bool(missing_artifact))
    target = policy.temporal_documents_min if assessment.split == "temporal_test" else policy.frozen_documents_min
    minimum("assigned_documents", overall["assigned"], target)
    minimum("primary_it_documents", metrics["slices"]["audience"].get("primary_it", {}).get("assigned", 0), 1)
    if assessment.split == "frozen_test":
        for name, target in policy.frozen_strata_min.items():
            minimum("stratum:" + name, metrics["slices"]["stratum"].get(name, {}).get("assigned", 0), target)

    # 전체 평균만으로 한 출처·핵심 IT·예외 유형의 실패를 가리지 않는다.
    quality = policy.quality
    quality_slices = [("overall", overall)]
    for dimension, values in metrics["slices"].items():
        quality_slices.extend((dimension + ":" + name, value) for name, value in values.items())
    for name, value in quality_slices:
        minimum(name + ":field_macro", value["field_macro_exact_match"], quality.field_macro_exact_match_min)
        for key, limit in (
            ("question_recall", quality.question_recall_min),
            ("question_precision", quality.question_precision_min),
            ("explicit_constraints", quality.explicit_constraint_exact_match_min),
            ("structural_evidence", quality.structural_evidence_validity_min),
            ("validated_readable", quality.validated_fraction_of_readable_eligible_min),
        ):
            result = value[key]
            # 문항 없는 유형처럼 일부 slice에 대상이 없을 수 있다. 100점으로 승격하지 않는다.
            if name != "overall" and result["denominator"] == 0:
                gates.append({"key": name + ":" + key, "status": "not_applicable", "observed": None, "required": limit})
            else:
                minimum(name + ":" + key, result["value"], limit)
        maximum(name + ":critical_errors", value["critical_errors"], 0)
        check(
            name + ":critical_review_complete",
            value["critical_unreviewed_candidates"] == 0,
            value["critical_unreviewed_candidates"],
            0,
            missing=value["critical_unreviewed_candidates"] > 0,
        )

    runtime, budget = metrics["runtime"], policy.runtime
    check(
        "runtime_budget",
        budget is not None,
        budget.model_dump() if budget else None,
        "frozen absolute limits",
        missing=budget is None,
    )
    check("runtime_measurement", runtime is not None, bool(runtime), True, missing=runtime is None)
    if runtime:
        check(
            "runtime_end_to_end",
            runtime["timing_scope"] == "end_to_end",
            runtime["timing_scope"],
            "end_to_end",
            missing=runtime["timing_scope"] != "end_to_end",
        )
        check(
            "all_assigned_timed",
            runtime["all_assigned_timed"],
            runtime["timed_documents"],
            overall["assigned"],
            missing=not runtime["all_assigned_timed"],
        )
        if runtime["memory_scope"] in {"board_used", "process_used"}:
            check(
                "memory_sampling",
                runtime["memory_sample_interval_seconds"] is not None,
                runtime["memory_sample_interval_seconds"],
                "sampling interval",
                missing=runtime["memory_sample_interval_seconds"] is None,
            )
    if runtime and budget:
        for key in ("hardware_id", "phase", "concurrency", "batch_size", "memory_scope"):
            check("runtime_condition:" + key, runtime[key] == getattr(budget, key), runtime[key], getattr(budget, key))
        maximum("runtime_p95_seconds", runtime["p95_seconds"], budget.p95_seconds_max)
        maximum("runtime_peak_mib", runtime["peak_mib"], budget.peak_mib_max)
        minimum(
            "runtime_successful_per_minute",
            runtime["successful_documents_per_minute"],
            budget.successful_documents_per_minute_min,
        )

    statuses = {gate["status"] for gate in gates}
    decision = (
        "blocked"
        if "fail" in statuses
        else ("insufficient_evidence" if "not_evaluable" in statuses else "eligible_for_manual_review")
    )
    return {
        "report_version": "posting-acceptance-report.v1",
        "evaluation_id": assessment.evaluation_id,
        "scope": "single_split_extraction_absolute_gates_only",
        "decision": decision,
        "assessment_sha256": canonical_sha256(assessment.model_dump()),
        "effective_policy_sha256": canonical_sha256(policy.model_dump()),
        "policy_id": policy.policy_id,
        "data_kind_declared": assessment.data_kind,
        "reference_kind_declared": assessment.reference_kind,
        "split": assessment.split,
        "metrics": metrics,
        "gates": gates,
        "publication_allowed": False,
        "adoption_allowed": False,
        "training_allowed": False,
        "remaining_checks": [
            "paired_baseline_and_adapter_comparison",
            "both_frozen_and_temporal_tests",
            "source_usage_and_independent_review_verification",
            "discovery_navigation_and_live_freshness",
            "service_integration_and_manual_adoption_decision",
        ],
    }
