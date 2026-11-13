import copy
import io
import json

import pytest

from modeling.question_navigation.local_form_lab import attachment_paths, cases, write_synthetic_files
from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_dataset import convert_action, validate_source
from modeling.question_navigation.visual_action_pilot import (
    LocalInference,
    material_catalog,
    material_goal,
    missing_materials,
    parse_action,
    pre_execution_rejection,
)
from modeling.question_navigation.visual_action_train import load_rows


def record_for(case):
    return {"target": {"operation": "fill", "element_id": "a", "value": case["expected"]["a"],
                       "box": {"x": 120, "y": 180, "width": 120, "height": 36}}}


def test_reference_conversion_preserves_value_authority():
    case = cases(1)[0]
    record = record_for(case)
    action = convert_action(record, case)
    assert action == {"name": "material_input", "arguments": {"reference": "profile.primary", "coordinate": [150., 220.]}}
    assert case["expected"]["a"] not in json.dumps(action, ensure_ascii=False)
    record["target"]["value"] = "fabricated"
    with pytest.raises(ValueError, match="실제 행동 값"):
        convert_action(record, case)


def test_no_files_and_outside_viewport_are_not_silently_fixed():
    case = cases(2)[1]
    record = record_for(case)
    record["target"].update(operation="upload", element_id="photo", value="photo")
    with pytest.raises(ValueError, match="파일 참조"):
        convert_action(record, case)
    record = record_for(case)
    record["target"]["box"]["y"] = 1000
    with pytest.raises(ValueError, match="화면 밖"):
        convert_action(record, case)


def test_catalog_and_goal_exclude_original_values():
    case = cases(4)[0]
    catalog, values = material_catalog(case)
    assert values["profile.primary"] == case["expected"]["a"]
    assert "files.photo" in catalog
    assert all(value not in material_goal(case) for value in values.values())
    assert "files.photo" not in material_catalog(cases(4)[1])[0]


def test_tool_parser_rejects_multiple_calls_and_arbitrary_text():
    text = '<tool_call>{"name":"material_input","arguments":{"reference":"profile.primary","coordinate":[20,30]}}</tool_call>'
    assert parse_action(text)["action"] == "material_input"
    with pytest.raises(ValueError):
        parse_action(text + text)
    with pytest.raises(ValueError):
        parse_action('__import__("os").system("invalid")')
    with pytest.raises(ValueError):
        parse_action(text.replace('"coordinate":[20,30]', '"coordinate":[20,30],"value":"invented"'))
    with pytest.raises(ValueError):
        parse_action('<tool_call>[1,2,3]</tool_call>')
    with pytest.raises(ValueError):
        parse_action('<tool_call>{"name":"computer_use","arguments":{}}</tool_call>')


@pytest.mark.parametrize("endpoint", ["https://example.com", "http://127.0.0.1.evil.test", "http://user:password@127.0.0.1", "http://127.0.0.1/redirect", "file:///tmp/x"])
def test_direct_inference_never_sends_screens_to_an_external_endpoint(endpoint):
    with pytest.raises(ValueError):
        LocalInference(endpoint)


def test_direct_inference_uses_explicit_loopback_path():
    assert LocalInference("http://127.0.0.1:8892").endpoint == "http://127.0.0.1:8892/v1/chat/completions"


def test_local_bridge_does_not_overwrite_remote_inference_timing(monkeypatch):
    import modeling.question_navigation.visual_action_pilot as pilot

    times = iter([5., 10.])
    monkeypatch.setattr(pilot.time, "monotonic", lambda: next(times))
    monkeypatch.setattr(pilot.urllib.request, "urlopen", lambda *a, **k: io.StringIO(
        '{"_jobis_server_wall_seconds":2.0,"choices":[]}'))
    response = LocalInference("http://127.0.0.1:8897").infer({})
    assert response["_jobis_server_wall_seconds"] == 2.
    assert response["_jobis_client_wall_seconds"] == 5.


def test_only_rejections_before_side_effects_can_be_retried():
    assert pre_execution_rejection(ValueError("입력 요소를 가리키지 않는 좌표"))
    assert pre_execution_rejection(json.JSONDecodeError("bad number", "1.2.3", 3))
    assert not pre_execution_rejection(ValueError("자료 입력 직후 대조 실패"))
    assert not pre_execution_rejection(ValueError("unexpected save failure"))


def test_completion_uses_successful_receipts_not_model_claims():
    records = [{"action": {"action": "material_input", "reference": "files.photo"}, "rejected": "invalid coordinate"},
               {"material_receipt": {"reference": "profile.primary", "field": "observed-input"}},
               {"action": {"action": "terminate", "text": "모두 완료"}}]
    assert missing_materials({"profile.primary", "files.photo"}, records) == ["files.photo"]


def test_screenshot_overwrite_and_duplicate_index_are_rejected(tmp_path):
    case = cases(2)[1]
    folder = tmp_path / case["id"]
    folder.mkdir()
    screen = folder / "000.png"
    screen.write_bytes(b"before")
    step = {**record_for(case), "episode": case["id"], "split": case["split"], "step_index": 0,
            "input": {"screenshot": screen.name, "screenshot_sha256": digest(screen)}}
    write_json(tmp_path / "report.json", {"results": [{"episode": case["id"], "status": "verified"}]})
    write_json(tmp_path / "cases.json", [case])
    write_json(folder / "steps.json", [step])
    assert len(validate_source(tmp_path)) == 1
    screen.write_bytes(b"after-overwritten")
    with pytest.raises(ValueError, match="해시"):
        validate_source(tmp_path)
    screen.write_bytes(b"before")
    write_json(folder / "steps.json", [step, copy.deepcopy(step)])
    with pytest.raises(ValueError, match="번호"):
        validate_source(tmp_path)


def test_training_loader_fails_on_split_drift_and_image_tampering(tmp_path):
    screen = tmp_path / "screen.png"
    screen.write_bytes(b"synthetic image")
    row = {"split": "train", "image_sha256": digest(screen),
           "messages": [{"content": [{"type": "image", "image": screen.name}]}]}
    path = tmp_path / "train.jsonl"
    path.write_text(json.dumps(row) + "\n", encoding="utf-8")
    write_json(tmp_path / "report.json", {"synthetic_only": True, "replay_verified": True,
                                          "data_sha256": {"train": digest(path)}})
    assert load_rows(tmp_path, "train") == [row]
    screen.write_bytes(b"modified")
    with pytest.raises(ValueError, match="화면 경로/해시"):
        load_rows(tmp_path, "train")
    path.write_text(json.dumps({**row, "split": "test"}) + "\n", encoding="utf-8")
    write_json(tmp_path / "report.json", {"synthetic_only": True, "replay_verified": True,
                                          "data_sha256": {"train": digest(path)}})
    with pytest.raises(ValueError, match="분할"):
        load_rows(tmp_path, "train")


def test_modified_binary_attachment_cannot_be_replayed_as_original(tmp_path):
    case = cases(1)[0]
    case["file_names"] = write_synthetic_files(tmp_path, True)
    folder = tmp_path / case["id"]
    folder.mkdir()
    screen = folder / "000.png"
    screen.write_bytes(b"before")
    step = {**record_for(case), "episode": case["id"], "split": case["split"], "step_index": 0,
            "input": {"screenshot": screen.name, "screenshot_sha256": digest(screen)}}
    paths = attachment_paths(tmp_path, case)
    write_json(tmp_path / "report.json", {"results": [{"episode": case["id"], "status": "verified",
                                                      "files_sha256": {key: digest(path) for key, path in paths.items()}}]})
    write_json(tmp_path / "cases.json", [case])
    write_json(folder / "steps.json", [step])
    assert len(validate_source(tmp_path)) == 1
    paths["document"].write_bytes(b"different attachment")
    with pytest.raises(ValueError, match="첨부 원본 해시"):
        validate_source(tmp_path)
