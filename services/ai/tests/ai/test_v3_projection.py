"""서비스 후보는 사실을 더하지 않고 원문 값·미상 범위를 보존한다."""

import copy

import pytest

from app.ai.intake_contract import IntakeRequest
from app.ai.v3_projection import project_fields


@pytest.mark.parametrize("unit,expected", [("character", "characters"), ("byte", "bytes"), ("word", "words")])
def test_question_mapping_preserves_false_and_unknown_constraints(case, unit, expected):
    case[1]["requested_fields"] = ["questions"]
    label = case[0]["label"]
    label["questions"]["items"][0]["length_unit"]["value"] = unit
    before = copy.deepcopy(label)
    result = project_fields(label, IntakeRequest.model_validate(case[1]))
    item = result["questions"]["items"][0]
    assert result["questions"]["status"] == "partial"
    assert item["length_unit"]["value"] == expected and item["count_spaces"]["value"] is False
    assert item["required"]["state"] == item["min_length"]["state"] == "unknown"
    assert label == before


def test_unknown_application_link_does_not_return_generated_url(case):
    case[1]["requested_fields"] = ["apply_link"]
    case[1]["snapshot"]["links"] = []
    result = project_fields(case[0]["label"], IntakeRequest.model_validate(case[1]))
    assert result == {"apply_link": {"state": "unknown", "value": None, "evidence_ids": []}}
