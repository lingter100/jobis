import json
from pathlib import Path

import pytest

from app.ai.acceptance_gate import assess, collection_policy
from tests.ai.acceptance_fixtures import declared_real, parsed
from tests.ai.acceptance_fixtures import test_policy as make_policy


def gate(result, key):
    return next(g for g in result["gates"] if g["key"] == key)


def test_met_thresholds_only_allow_manual_review_and_never_training_or_publication():
    result = assess(parsed(declared_real()), make_policy())
    assert result["decision"] == "eligible_for_manual_review"
    assert not any(result[k] for k in ("adoption_allowed", "publication_allowed", "training_allowed"))
    assert "both_frozen_and_temporal_tests" in result["remaining_checks"]


def test_repository_policy_is_still_proposal_with_unset_runtime_and_real_sample_targets():
    path = Path(__file__).parents[2] / "evaluation/collection/policy.json"
    original = path.read_bytes()
    policy = collection_policy(json.loads(original))
    assert (policy.frozen_documents_min, policy.temporal_documents_min) == (200, 50)
    assert policy.runtime is None and policy.status == "proposal_not_frozen"
    result = assess(parsed(declared_real()), policy)
    assert gate(result, "policy_frozen_before_test")["status"] == "not_evaluable"
    assert gate(result, "runtime_budget")["status"] == "not_evaluable"
    assert gate(result, "assigned_documents")["status"] == "fail"
    assert path.read_bytes() == original


@pytest.mark.parametrize(
    "changes,key,status",
    [
        ({"data_kind": "synthetic"}, "real_data", "not_evaluable"),
        ({"reference_kind": "teacher_assisted"}, "independent_reference", "not_evaluable"),
        ({"reference_kind": "agent"}, "independent_reference", "not_evaluable"),
        ({"reference_kind": "teacher"}, "independent_reference", "not_evaluable"),
        ({"split": "development"}, "test_split", "not_evaluable"),
        ({"usage_permission": "unknown"}, "usage_permission", "not_evaluable"),
        ({"usage_permission": "denied"}, "usage_permission", "fail"),
        ({"leakage_check": "detected"}, "leakage_check", "fail"),
        ({"leakage_check": "unknown"}, "leakage_check", "not_evaluable"),
        ({"candidate_frozen_at": None}, "candidate_frozen_before_test", "not_evaluable"),
        ({"reference_frozen_at": None}, "reference_frozen_before_test", "not_evaluable"),
        ({"dataset_frozen_at": "2026-10-23T11:00:00+09:00"}, "dataset_frozen_before_test", "fail"),
        ({"test_used_for_tuning": True}, "test_not_used_for_tuning", "fail"),
        ({"runtime": None}, "runtime_measurement", "not_evaluable"),
    ],
)
def test_evidence_prerequisites_are_not_replaced_by_high_scores(changes, key, status):
    result = assess(parsed(declared_real(**changes)), make_policy())
    assert result["decision"] != "eligible_for_manual_review"
    assert gate(result, key)["status"] == status


def test_critical_error_blocks_even_otherwise_perfect_metrics_and_null_is_not_zero():
    data = declared_real()
    data["results"][0]["critical_errors"] = 1
    assert assess(parsed(data), make_policy())["decision"] == "blocked"
    data["results"][0]["critical_errors"] = None
    assert assess(parsed(data), make_policy())["decision"] == "insufficient_evidence"


def test_zero_question_slice_is_not_scored_as_100_but_zero_entire_test_cannot_pass():
    data = declared_real()
    data["assigned"][0].update(expected_questions=0, strata=["confirmed_no_questions_in_scope"])
    data["results"][0]["question_tp"] = 0
    result = assess(parsed(data), make_policy())
    assert gate(result, "stratum:confirmed_no_questions_in_scope:question_recall")["status"] == "not_applicable"
    assert result["decision"] == "eligible_for_manual_review"
    for doc, row in zip(data["assigned"], data["results"]):
        doc["expected_questions"] = row["question_tp"] = 0
    assert assess(parsed(data), make_policy())["decision"] == "insufficient_evidence"


@pytest.mark.parametrize(
    "changes,key,status",
    [
        ({"document_seconds": None}, "all_assigned_timed", "not_evaluable"),
        ({"document_seconds": {"d0": 1.0}}, "all_assigned_timed", "not_evaluable"),
        ({"memory_scope": "torch_allocated"}, "runtime_condition:memory_scope", "fail"),
        ({"memory_sample_interval_seconds": None}, "memory_sampling", "not_evaluable"),
        ({"timing_scope": "model_only"}, "runtime_end_to_end", "not_evaluable"),
        ({"concurrency": 2}, "runtime_condition:concurrency", "fail"),
        ({"phase": "cold"}, "runtime_condition:phase", "fail"),
        ({"peak_mib": 111.0}, "runtime_peak_mib", "fail"),
        ({"document_seconds": {f"d{i}": 3.0 for i in range(4)}}, "runtime_p95_seconds", "fail"),
        ({"wall_seconds": 100.0}, "runtime_successful_per_minute", "fail"),
    ],
)
def test_runtime_units_conditions_and_missing_measurements(changes, key, status):
    data = declared_real()
    data["runtime"].update(changes)
    result = assess(parsed(data), make_policy())
    assert gate(result, key)["status"] == status
    assert result["decision"] != "eligible_for_manual_review"


def test_missing_artifact_and_overall_average_cannot_hide_a_bad_family():
    data = declared_real()
    data["artifact"]["model_revision"] = None
    assert gate(assess(parsed(data), make_policy()), "artifact_versions")["status"] == "not_evaluable"
    data["results"][0]["question_fp"] = 1
    result = assess(parsed(data), make_policy())
    assert gate(result, "source_family:f0:question_precision")["status"] == "fail"
