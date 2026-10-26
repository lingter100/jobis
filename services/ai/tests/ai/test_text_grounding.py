"""모델 진술과 독립적인 한국어 인용 구간 회귀."""

import json

import pytest

from app.ai.intake_contract import IntakeRequest
from app.ai.text_grounding import validate_evidence


@pytest.mark.parametrize("suffix,expected", [("", "exact_unique"), ("회사:\n\t예시연구소", "ambiguous")])
def test_exact_first_match_does_not_hide_normalized_duplicate(case, suffix, expected):
    case[1]["snapshot"]["documents"][0]["text"] += suffix
    checks, issues = validate_evidence(
        json.loads(case[0]["raw"]), case[0]["label"], IntakeRequest.model_validate(case[1])
    )
    assert checks[0]["grounding"] == expected
    assert bool(issues) == bool(suffix)


def test_image_source_cannot_be_promoted_to_text_by_postprocessor(case):
    raw = json.loads(case[0]["raw"])
    raw["evidence"][0]["source"] = "image"
    checks, issues = validate_evidence(raw, case[0]["label"], IntakeRequest.model_validate(case[1]))
    assert checks[0]["grounding"] == "unverified"
    assert issues[0]["code"] == "EVIDENCE_KIND_CHANGED"
