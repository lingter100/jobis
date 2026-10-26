import copy

import pytest
from pydantic import ValidationError

from app.ai.acceptance_metrics import ratio, summarize
from tests.ai.acceptance_fixtures import assessment_dict, parsed


def test_missing_and_failed_documents_remain_in_every_applicable_denominator():
    data = assessment_dict()
    data["results"].pop()
    data["results"][0].update(outcome="truncated", validated=False)
    before = copy.deepcopy(data)
    result = summarize(parsed(data))
    overall = result["overall"]
    assert overall["outcomes"] == {"truncated": 1, "ok": 2, "missing": 1}
    assert overall["field_macro_exact_match"] == 0.5
    assert overall["questions"] == {"tp": 4, "fp": 0, "fn": 4}
    assert overall["explicit_constraints"]["value"] == 0.5
    assert overall["end_to_end_success"]["value"] == 0.5
    assert result["runtime"]["successful_documents_per_minute"] == 12
    assert data == before


def test_empty_denominator_is_not_perfect_and_intervals_retain_uncertainty():
    assert ratio(0, 0)["value"] is None
    assert ratio(0, 0)["wilson95"] is None
    assert ratio(0, 200)["wilson95"][1] > 0.018
    assert ratio(200, 200)["wilson95"][0] < 0.982
    result = summarize(parsed(assessment_dict(0)))
    assert result["overall"]["field_macro_exact_match"] is None
    assert result["runtime"]["p95_seconds"] is None


def test_confirmed_empty_questions_are_measured_separately():
    data = assessment_dict()
    for doc, row in zip(data["assigned"], data["results"]):
        doc["expected_questions"] = row["question_tp"] = 0
    data["results"][0]["question_fp"] = 1
    result = summarize(parsed(data))["overall"]
    assert result["confirmed_no_questions_accuracy"]["value"] == 0.75
    assert result["question_recall"]["value"] is None


def test_nearest_rank_latency_and_batch_throughput_are_separate():
    data = assessment_dict()
    data["runtime"]["document_seconds"] = {"d0": 1.0, "d1": 2.0, "d2": 3.0, "d3": 4.0}
    result = summarize(parsed(data))["runtime"]
    assert (result["p50_seconds"], result["p95_seconds"]) == (2, 4)
    data["runtime"].update(batch_size=4, document_seconds=None)
    result = summarize(parsed(data))["runtime"]
    assert result["p95_seconds"] is None
    assert result["successful_documents_per_minute"] == 24


def test_slices_do_not_hide_primary_it_failures_or_add_overlapping_documents():
    data = assessment_dict()
    data["assigned"][0]["strata"] = ["conflict_or_change", "partial_or_auth_required"]
    data["assigned"][1]["audience"] = "auxiliary"
    data["results"][0]["fields_correct"] = []
    result = summarize(parsed(data))
    assert result["overall"]["assigned"] == 4
    assert result["slices"]["audience"]["primary_it"]["field_macro_exact_match"] == pytest.approx(2 / 3)
    assert result["slices"]["stratum"]["conflict_or_change"]["field_macro_exact_match"] == 0


@pytest.mark.parametrize(
    "mutation",
    [
        lambda d: d["assigned"].append(d["assigned"][0]),
        lambda d: d["results"].append(d["results"][0]),
        lambda d: d["results"][0].update(document_id="not-assigned"),
        lambda d: d["results"][0].update(question_tp=3),
        lambda d: d["results"][0].update(constraints_correct=3),
        lambda d: d["results"][0].update(evidence_valid=3),
        lambda d: d["results"][0].update(outcome="failed"),
        lambda d: d["results"][0].update(fields_correct=["company", "company"]),
        lambda d: d["results"][0].update(question_tp=True),
        lambda d: d["assigned"][0].update(strata=["conflict_or_change"] * 2),
        lambda d: d["assigned"][0].update(strata=["confirmed_no_questions_in_scope"]),
        lambda d: d["runtime"].update(peak_mib=float("nan")),
        lambda d: d["runtime"].update(wall_seconds=0.0),
        lambda d: d["runtime"].update(document_seconds={"d0": 11.0}),
        lambda d: d["runtime"].update(document_seconds={"extra": 1.0}),
        lambda d: d.update(assessment_started_at="2026-10-23T10:00:00"),
        lambda d: d["artifact"].update(schema_version="posting-extract.v2"),
    ],
)
def test_invalid_evaluation_metadata_is_rejected(mutation):
    data = assessment_dict()
    mutation(data)
    with pytest.raises(ValidationError):
        parsed(data)
