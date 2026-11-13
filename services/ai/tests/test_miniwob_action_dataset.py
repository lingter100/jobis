import copy
import json

import pytest

from modeling.question_navigation.miniwob_action_dataset import convert, fingerprint, read_batch
from modeling.question_navigation.miniwob_collection import REVISION
from modeling.question_navigation.public_browser_data import digest, write_json


def record():
    return {"task": "enter-text", "seed": 0, "split": "train", "step": 0,
            "input": {"goal": 'Enter "Example" into the text field and press Submit.', "history": []},
            "target": {"operation": "fill", "coordinate": [20, 30], "value": "Example"},
            "verification": "native_reward_1_and_completed"}


def test_only_observed_text_can_become_material_reference():
    row = record()
    action = convert(row)
    assert action["name"] == "material_input"
    assert "Example" not in json.dumps(action)
    row["target"]["value"] = "fabricated"
    with pytest.raises(ValueError, match="입력 원문"):
        convert(row)


@pytest.mark.parametrize("coordinate", [[True, 30], [float("nan"), 20], [float("inf"), 20], [1001, 1]])
def test_invalid_coordinates_cannot_enter_replay(coordinate):
    row = record()
    row["target"]["coordinate"] = coordinate
    with pytest.raises(ValueError, match="좌표"):
        convert(row)


def test_filename_changes_do_not_hide_full_example_duplicates():
    row = {"messages": [{"content": [{"type": "image", "image": "one.png"}, {"type": "text", "text": "goal"}]}],
           "image_sha256": "screen-hash", "completion": "action"}
    other = copy.deepcopy(row)
    other["messages"][0]["content"][0]["image"] = "two.png"
    assert fingerprint(row) == fingerprint(other)
    other["messages"][0]["content"][1]["text"] = "other goal"
    assert fingerprint(row) != fingerprint(other)


def test_source_action_tampering_and_split_drift_are_rejected(tmp_path):
    folder = tmp_path / "enter-text-000"
    folder.mkdir()
    image = folder / "000.png"
    image.write_bytes(b"synthetic screen")
    row = record()
    row["input"].update(screenshot=image.name, screenshot_sha256=digest(image))
    write_json(folder / "steps.json", [row])
    write_json(tmp_path / "report.json", {"source_revision": REVISION, "synthetic_only": True, "results": [
        {"task": "enter-text", "seed": 0, "split": "train", "success": True, "actions": 1,
         "score": {"raw": 1, "done": True}}]})
    assert len(read_batch(tmp_path)) == 1
    row["split"] = "test"
    write_json(folder / "steps.json", [row])
    with pytest.raises(ValueError, match="순서/분할"):
        read_batch(tmp_path)
    row["split"] = "train"
    write_json(folder / "steps.json", [row])
    image.write_bytes(b"overwritten after screenshot")
    with pytest.raises(ValueError, match="화면 해시"):
        read_batch(tmp_path)
