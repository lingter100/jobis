import copy
import json
import zipfile

import pytest
from test_outcome_dataset import sample as outcome_sample

from modeling.question_navigation.contract import digest
from modeling.question_navigation.demonstration_dataset import REVIEW_CHECKS, VERSION, file_hash
from modeling.question_navigation.grounded_fill_dataset import build, grounded_rows
from modeling.question_navigation.outcome_dataset import EvidenceStore


def sample(tmp_path):
    manifest, case = outcome_sample(tmp_path)
    screen = EvidenceStore(manifest["sources"]).read(case["proof"]["observation"])
    calls = {}
    for key, method, start, params, result in [
        ("before", "ariaSnapshot", 1, {"selector": "body"}, {"snapshot": screen}),
        ("fill", "fill", 3, {"selector": "#name", "value": "PRIVATE_CANARY_PERSON"}, {}),
        ("read", "inputValue", 5, {"selector": "#name"}, {"value": "PRIVATE_CANARY_PERSON"}),
    ]:
        calls[key] = {
            "before": {"type": "before", "callId": key, "method": method, "startTime": start, "params": params},
            "after": {"type": "after", "callId": key, "endTime": start + 1, "result": result, "_wall_end_ms": 0},
        }
    episode = {
        "schema_version": VERSION,
        "episode_id": "test-episode",
        "site_family": "synthetic",
        "group_id": "form-01",
        "environment": "synthetic",
        "teacher": "codex",
        "trace_sha256": "a" * 64,
        "steps": [
            {
                "id": "s1",
                "call_id": "fill",
                "observation": {
                    "text": "이름",
                    "reference_keys": ["profile.full_name"],
                    "elements": [
                        {"id": "name", "role": "textbox", "label": "이름", "selector_sha256": digest("#name")}
                    ],
                },
                "action": {"kind": "fill", "element_id": "name", "value_ref": "profile.full_name"},
                "verification": {"status": "verified", "read_call_id": "read"},
            }
        ],
        "grounding": {
            "s1": {
                "observation_call_id": "before",
                "observation_source": case["proof"]["observation"],
                "segments": ["이름"],
                "outcome_case_id": case["id"],
            }
        },
    }
    return episode, calls, manifest, [case]


def review(episode, manifest, cases):
    return {
        "episode_sha256": digest(episode),
        "manifest_sha256": digest(manifest),
        "cases_sha256": digest(cases),
        "reviewer_kind": "agent",
        **dict.fromkeys(REVIEW_CHECKS, True),
    }


def test_actual_before_source_binding_and_readback_are_required(tmp_path):
    episode, calls, manifest, cases = sample(tmp_path)
    rows = grounded_rows(
        episode, review(episode, manifest, cases), calls, "a" * 64, "test", manifest, cases, ["PRIVATE_CANARY_PERSON"]
    )
    assert len(rows) == 1 and rows[0]["grounding"]["outcome_case_id"] == cases[0]["id"]
    assert "PRIVATE_CANARY_PERSON" not in json.dumps(rows)
    assert rows[0]["split"] == "test" and rows[0]["reviewer_kind"] == "agent"


@pytest.mark.parametrize(
    "fault,code",
    [
        ("late_before", "TRACE_ORDER_INVALID"),
        ("different_source", "BEFORE_SOURCE_MISMATCH"),
        ("invented_segment", "OBSERVATION_SEGMENT_NOT_GROUNDED"),
        ("invented_label", "ELEMENT_LABEL_NOT_OBSERVED"),
        ("wrong_scope", "OUTCOME_SCOPE_MISMATCH"),
        ("submitted", "DRAFT_FIELD_OUTCOME_REQUIRED"),
        ("wrong_reference", "ACTION_MATERIAL_MISMATCH"),
        ("wrong_value_and_matching_read", "ACTION_VALUE_SOURCE_MISMATCH"),
        ("old_draft_value", "MAPPING_READBACK_MISMATCH"),
        ("stale_manifest", "SOURCE_REVIEW_STALE"),
        ("stale_cases", "OUTCOME_REVIEW_STALE"),
        ("late_fill", "ACTION_AFTER_SAVED_OUTCOME"),
        ("private_name", "KNOWN_PRIVATE_VALUE"),
    ],
)
def test_rejects_false_action_gold(tmp_path, fault, code):
    episode, calls, manifest, cases = sample(tmp_path)
    if fault == "late_before":
        calls["before"]["after"]["endTime"] = 9
    elif fault == "different_source":
        calls["before"]["after"]["result"]["snapshot"] = "다른 화면"
    elif fault == "invented_segment":
        episode["grounding"]["s1"]["segments"] = ["없는 필드"]
    elif fault == "invented_label":
        episode["steps"][0]["observation"]["elements"][0]["label"] = "다른 필드"
    elif fault == "wrong_scope":
        cases[0]["group_id"] = "another-form"
    elif fault == "submitted":
        cases[0]["proof"]["readback_stage"] = "submitted_readonly"
    elif fault == "wrong_reference":
        manifest["bindings"]["profile.address"] = copy.deepcopy(manifest["bindings"]["profile.full_name"])
        episode["steps"][0]["action"]["value_ref"] = "profile.address"
        episode["steps"][0]["observation"]["reference_keys"].append("profile.address")
    elif fault == "wrong_value_and_matching_read":
        calls["fill"]["before"]["params"]["value"] = "WRONG_VALUE"
        calls["read"]["after"]["result"]["value"] = "WRONG_VALUE"
    elif fault == "old_draft_value":
        cases[0]["proof"]["readback"]["pointer"] = "/different"
    elif fault == "late_fill":
        calls["fill"]["after"]["_wall_end_ms"] = 1e13
    rv = review(episode, manifest, cases)
    if fault == "stale_manifest":
        rv["manifest_sha256"] = "b" * 64
    elif fault == "stale_cases":
        rv["cases_sha256"] = "b" * 64
    private_values = ["사용자 성명"] if fault == "private_name" else []
    with pytest.raises(ValueError, match=code):
        grounded_rows(episode, rv, calls, "a" * 64, "test", manifest, cases, private_values)


def test_export_keeps_private_inputs_outside_output_and_refuses_overwrite(tmp_path):
    episode, calls, manifest, cases = sample(tmp_path)
    trace = tmp_path / "trace.zip"
    with zipfile.ZipFile(trace, "w") as archive:
        anchor = {"type": "context-options", "wallTime": 0, "monotonicTime": 0}
        archive.writestr(
            "trace.trace",
            json.dumps(anchor) + "\n" + "\n".join(json.dumps(e) for call in calls.values() for e in call.values()),
        )
    episode["trace_sha256"] = file_hash(trace)
    rv = review(episode, manifest, cases)
    output = tmp_path / "dataset"
    report = build(episode, rv, trace, manifest, cases, {"synthetic": "test"}, ["PRIVATE_CANARY_PERSON"], output)
    assert report["accepted_fill_actions"] == 1
    assert {p.name for p in output.iterdir()} == {"report.json", "test.jsonl"}
    assert "PRIVATE_CANARY_PERSON" not in (output / "test.jsonl").read_text()
    assert not list(tmp_path.glob(".grounded-trace-*"))
    with pytest.raises(FileExistsError):
        build(episode, rv, trace, manifest, cases, {"synthetic": "test"}, [], output)


@pytest.mark.parametrize("different_target", [True, False])
def test_same_visible_observation_cannot_hide_different_rows_or_duplicate_examples(tmp_path, different_target):
    episode, calls, manifest, cases = sample(tmp_path)
    manifest["bindings"]["profile.other_name"] = copy.deepcopy(manifest["bindings"]["profile.full_name"])
    episode["steps"][0]["observation"]["reference_keys"].append("profile.other_name")
    second = copy.deepcopy(episode["steps"][0])
    second.update(id="s2", call_id="fill2")
    second["verification"]["read_call_id"] = "read2"
    calls["fill2"] = copy.deepcopy(calls["fill"])
    calls["fill2"]["before"]["startTime"] = 7
    calls["fill2"]["after"]["endTime"] = 8
    calls["read2"] = copy.deepcopy(calls["read"])
    calls["read2"]["before"]["startTime"] = 9
    calls["read2"]["after"]["endTime"] = 10
    proof = copy.deepcopy(episode["grounding"]["s1"])
    if different_target:
        second["action"]["value_ref"] = "profile.other_name"
        other = copy.deepcopy(cases[0])
        other["id"] = "other-case"
        other["target"]["material_ref"] = "profile.other_name"
        other["proof"]["binding"] = "profile.other_name"
        other["input"]["materials"][0]["ref"] = "profile.other_name"
        cases.append(other)
        proof["outcome_case_id"] = other["id"]
    episode["steps"].append(second)
    episode["grounding"]["s2"] = proof
    code = "AMBIGUOUS_ACTION_OBSERVATION" if different_target else "DUPLICATE_ACTION_EXAMPLE"
    with pytest.raises(ValueError, match=code):
        grounded_rows(episode, review(episode, manifest, cases), calls, "a" * 64, "test", manifest, cases, [])
