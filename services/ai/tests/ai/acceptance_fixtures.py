"""서비스 판정 회귀용 가상 채점표. 실제 공고·사람 gold·측정값이 아니다."""

from app.ai.acceptance_contract import CORE_FIELDS, Assessment


def assessment_dict(count=4):
    return {
        "assessment_version": "posting-acceptance.v1",
        "evaluation_id": "synthetic-acceptance",
        "data_kind": "synthetic",
        "reference_kind": "agent",
        "split": "development",
        "artifact": {
            "schema_version": "posting-extract.v3",
            "prompt_version": "fixture",
            "model_id": "synthetic/model",
            "code_revision": "a" * 40,
            "model_revision": "b" * 40,
            "prompt_sha256": "c" * 64,
            "schema_sha256": "d" * 64,
            "config_sha256": "e" * 64,
        },
        "dataset_sha256": "1" * 64,
        "split_sha256": "2" * 64,
        "reference_sha256": "3" * 64,
        "assessment_started_at": "2026-10-23T10:00:00+09:00",
        "candidate_frozen_at": "2026-10-22T10:00:00+09:00",
        "dataset_frozen_at": "2026-10-22T10:00:00+09:00",
        "reference_frozen_at": "2026-10-22T10:00:00+09:00",
        "test_used_for_tuning": False,
        "usage_permission": "confirmed",
        "leakage_check": "checked_clean",
        "assigned": [
            {
                "document_id": f"d{i}",
                "group_id": f"g{i}",
                "source_family": f"f{i % 2}",
                "audience": "primary_it",
                "strata": [],
                "expected_questions": 2,
                "expected_constraints": 2,
                "readable_eligible": True,
            }
            for i in range(count)
        ],
        "results": [
            {
                "document_id": f"d{i}",
                "outcome": "ok",
                "fields_correct": list(CORE_FIELDS),
                "question_tp": 2,
                "question_fp": 0,
                "constraints_correct": 2,
                "evidence_valid": 2,
                "evidence_total": 2,
                "critical_errors": 0,
                "validated": True,
            }
            for i in range(count)
        ],
        "runtime": {
            "hardware_id": "synthetic-hardware",
            "phase": "warm",
            "timing_scope": "end_to_end",
            "concurrency": 1,
            "batch_size": 1,
            "wall_seconds": 10.0,
            "document_seconds": {f"d{i}": 1.0 for i in range(count)},
            "memory_scope": "board_used",
            "peak_mib": 100.0,
            "memory_sample_interval_seconds": 0.5,
        },
    }


def declared_real(**changes):
    # 소비자가 전달받은 선언의 분기를 시험한다. 실제 사람 검수 데이터를 만들지 않는다.
    data = assessment_dict()
    data.update(data_kind="real", reference_kind="independent_blind_human", split="frozen_test")
    data.update(changes)
    return data


def test_policy():
    from app.ai.acceptance_gate import AcceptancePolicy

    return AcceptancePolicy.model_validate(
        {
            "policy_id": "synthetic-policy",
            "status": "frozen",
            "frozen_at": "2026-10-22T09:00:00+09:00",
            "frozen_documents_min": 4,
            "temporal_documents_min": 4,
            "frozen_strata_min": {},
            "quality": {
                "field_macro_exact_match_min": 0.95,
                "question_precision_min": 0.95,
                "question_recall_min": 0.95,
                "explicit_constraint_exact_match_min": 0.98,
                "structural_evidence_validity_min": 1.0,
                "observed_critical_false_publications_max": 0,
                "validated_fraction_of_readable_eligible_min": 0.8,
            },
            "runtime": {
                "hardware_id": "synthetic-hardware",
                "phase": "warm",
                "concurrency": 1,
                "batch_size": 1,
                "memory_scope": "board_used",
                "p95_seconds_max": 2.0,
                "successful_documents_per_minute_min": 20.0,
                "peak_mib_max": 110.0,
            },
        }
    )


def parsed(data=None):
    return Assessment.model_validate(data or assessment_dict())
