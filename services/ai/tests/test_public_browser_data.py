import copy
import json

import pytest

from modeling.question_navigation.public_browser_data import convert_task, validate_entry


def task():
    return {"annotation_id": "synthetic-task", "website": "example.invalid", "confirmed_task": "이름 입력",
            "action_reprs": ["과거 행동", "현재 정답 비밀", "미래 행동 비밀"], "actions": [
                {"action_uid": str(i), "cleaned_html": '<input backend_node_id="7" aria-label="이름">',
                 "operation": {"op": "TYPE", "original_op": "TYPE", "value": "합성 이름"},
                 "pos_candidates": [{"backend_node_id": "7", "is_original_target": True}],
                 "neg_candidates": [{"backend_node_id": "8", "is_original_target": False}]}
                for i in range(3)]}


def test_current_future_actions_and_gold_flags_not_in_input():
    rows, rejected = convert_task(task())
    assert not rejected
    assert rows[1]["input"]["history"] == ["과거 행동"]
    encoded = json.dumps(rows[1]["input"], ensure_ascii=False)
    assert all(x not in encoded for x in ["현재 정답 비밀", "미래 행동 비밀", "pos_candidates", "is_original_target"])
    assert rows[1]["target"]["node_id"] == "7"
    assert rows[0]["training_status"] == "quarantine_requires_content_review"


def test_missing_original_target_is_not_filled_from_future():
    data = task()
    data["actions"][0]["pos_candidates"] = []
    rows, rejected = convert_task(data)
    assert len(rows) == 2 and rejected == {"original_target_missing_or_ambiguous": 1}


def test_target_not_visible_in_cleaned_html_is_rejected():
    data = task()
    data["actions"][0]["cleaned_html"] = '<input backend_node_id="70">'
    rows, rejected = convert_task(data)
    assert len(rows) == 2 and rejected == {"target_not_in_observation": 1}


def test_hover_is_not_mislabeled_as_click():
    data = task()
    data["actions"][0]["operation"] = {"op": "CLICK", "original_op": "HOVER"}
    rows, rejected = convert_task(data)
    assert len(rows) == 2 and rejected == {"original_operation_differs": 1}


@pytest.mark.parametrize("path", ["test.zip", "data/test/test_0.json", "../train_0.json", "scores_all_data.pkl"])
def test_only_official_train_paths(path):
    with pytest.raises(ValueError):
        validate_entry({"path": path})


def test_lfs_size_must_match():
    data = {"path": "data/train/train_0.json", "size": 2, "lfs": {"oid": "a" * 64, "size": 2}}
    assert validate_entry(data)[1] == 2
    broken = copy.deepcopy(data)
    broken["lfs"]["size"] = 3
    with pytest.raises(ValueError):
        validate_entry(broken)
