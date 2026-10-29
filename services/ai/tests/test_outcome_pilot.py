import json

import pytest

from modeling.question_navigation.outcome_pilot import messages, score, strict_json, summarize


def row(task, target):
    return {
        "task": task,
        "messages": [
            {"role": "system", "content": "system"},
            {"role": "user", "content": "input"},
            {"role": "assistant", "content": json.dumps(target)},
        ],
    }


def test_contract_is_identical_for_training_and_inference_and_source_is_unchanged():
    value = row("field_mapping", {})
    assert messages(value, True)[:-1] == messages(value)
    assert value["messages"][0]["content"] == "system"


@pytest.mark.parametrize("raw", ['{"x":1,"x":2}', "```json\n{}\n```", "[]", '{"x":NaN}'])
def test_invalid_json_contracts_are_rejected(raw):
    with pytest.raises((ValueError, TypeError)):
        strict_json(raw)


def test_wrong_reference_is_not_hidden_by_correct_action():
    value = row("field_mapping", {"field_id": "name", "material_ref": "profile.name", "decision": "fill"})
    result = score(value, '{"field_id":"name","material_ref":"profile.email","decision":"fill"}')
    assert not result["exact"] and not result["material_match"] and result["decision_match"]


def test_duplicate_questions_are_added_and_missing_question_is_not_matched_twice():
    a = {
        "id": "q1",
        "text": "첫 문항",
        "max_length": 100,
        "length_unit": "character",
        "required": True,
        "count_spaces": None,
        "condition": "현재 양식",
    }
    b = {**a, "id": "q2", "text": "다른 문항"}
    value = row("questions", {"status": "observed", "questions": [a, b]})
    result = score(value, json.dumps({"status": "observed", "questions": [a, a]}))
    assert (result["matched_text"], result["omitted"], result["added"], result["matched_metadata"]) == (1, 1, 1, 1)


def test_boolean_and_numeric_metadata_are_distinct():
    a = {
        "id": "q1",
        "text": "문항",
        "max_length": 100,
        "length_unit": "character",
        "required": True,
        "count_spaces": None,
        "condition": "현재 양식",
    }
    value = row("questions", {"status": "observed", "questions": [a]})
    result = score(value, json.dumps({"status": "observed", "questions": [{**a, "required": 1}]}))
    assert not result["exact"] and result["matched_text"] == 1 and result["matched_metadata"] == 0


def test_invalid_output_counts_all_expected_questions_as_missing():
    value = row("questions", {"status": "observed", "questions": [{"text": "하나"}, {"text": "둘"}]})
    assert score(value, "bad")["omitted"] == 2


def test_summary_includes_failed_rows_in_latency_and_denominator():
    rows = [
        {
            "score": {"task": "questions", "exact": False, "omitted": 2},
            "seconds": 10,
            "peak_allocated_mib": 5,
            "peak_reserved_mib": 6,
        },
        {
            "score": {"task": "questions", "exact": True, "omitted": 0},
            "seconds": 1,
            "peak_allocated_mib": 4,
            "peak_reserved_mib": 7,
        },
    ]
    result = summarize(rows)
    assert result["tasks"]["questions"]["count"] == 2
    assert result["latency_p95_s"] == 10 and result["peak_reserved_mib"] == 7
