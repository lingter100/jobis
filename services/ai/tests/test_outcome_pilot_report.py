import json

import pytest

from modeling.question_navigation.outcome_pilot_report import audit_score, report


def example(task, gold):
    return {"id": "one", "split": "dev", "task": task, "messages": [{"content": json.dumps(gold)}]}


def question():
    return {"id": "source-id", "text": "(선택) 지원 동기", "max_length": 100, "required": False}


def test_extra_mapping_key_is_format_failure_not_wrong_mapping():
    gold = {"field_id": "name", "material_ref": "profile.name", "decision": "fill"}
    scored = audit_score(example("field_mapping", gold), json.dumps({**gold, "task": "field_mapping"}))
    assert not scored["exact"] and scored["core_fields_match"] and scored["extra_keys_only"]


def test_only_question_ids_are_ignored_in_separate_metric():
    gold = {"status": "observed", "questions": [question()]}
    pred = {**gold, "questions": [{**question(), "id": "q1"}]}
    scored = audit_score(example("questions", gold), json.dumps(pred))
    assert not scored["exact"] and scored["exact_without_ids"]
    pred["questions"][0]["text"] = "지원 동기"
    assert not audit_score(example("questions", gold), json.dumps(pred))["exact_without_ids"]


def test_all_missing_is_not_hidden_by_negative_bundles():
    empty = {"status": "none_observed", "questions": []}
    scored = audit_score(example("questions", {"status": "observed", "questions": [question()]}), json.dumps(empty))
    assert scored["positive_bundle"] and scored["unexpected_empty"] and not scored["correct_empty"]
    scored = audit_score(example("questions", empty), json.dumps(empty))
    assert scored["empty_gold"] and scored["correct_empty"] and not scored["unexpected_empty"]


def test_bool_metadata_is_not_equal_to_number():
    gold = {"status": "observed", "questions": [question()]}
    pred = {**gold, "questions": [{**question(), "required": 0}]}
    assert not audit_score(example("questions", gold), json.dumps(pred))["exact_without_ids"]


@pytest.mark.parametrize("ids", [[], ["other"], ["one", "one"]])
def test_missing_extra_or_duplicate_predictions_cannot_shrink_denominator(ids):
    with pytest.raises(ValueError, match="ID_SET"):
        report([example("questions", {"status": "none_observed", "questions": []})], [{"id": i} for i in ids])
