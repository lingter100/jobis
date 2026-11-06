import copy
import json
import zipfile

import pytest

from modeling.question_navigation.workflow_trace_index import align_events, build_index, read_calls


def sample(tmp_path, *, anchor=True, failed=False, complete=True):
    events = [{"type": "context-options", "wallTime": 1793145600000, "monotonicTime": 1000}] if anchor else []
    events.append(
        {
            "type": "before",
            "callId": "PRIVATE_CANARY_CALL_ID",
            "method": "fill",
            "startTime": 1100,
            "params": {"selector": "#PRIVATE_CANARY_SELECTOR", "value": "PRIVATE_CANARY_VALUE"},
        }
    )
    if complete:
        after = {"type": "after", "callId": "PRIVATE_CANARY_CALL_ID", "endTime": 1200}
        if failed:
            after["error"] = {"message": "PRIVATE_CANARY_ERROR"}
        events.append(after)
    path = tmp_path / "trace.zip"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("trace.trace", "\n".join(json.dumps(event) for event in events))
    return path


def event(kind="fill"):
    return {
        "id": "private-source-id",
        "action": {"kind": kind, "target": "합성 양식의 입력칸"},
        "before": {"at": "2026-10-28T00:00:00.000Z"},
        "startedAt": "2026-10-28T00:00:00.050Z",
        "finishedAt": "2026-10-28T00:00:00.300Z",
        "after": {"at": "2026-10-28T00:00:00.400Z"},
        "status": "completed",
    }


def test_wall_clock_alignment_does_not_emit_values_or_original_ids(tmp_path):
    path = sample(tmp_path)
    calls = read_calls(path)
    assert calls[0]["start_ms"] == 1793145600100
    workflow = tmp_path / "workflow.json"
    workflow.write_text(json.dumps({"events": [event()]}), encoding="utf-8")
    out = tmp_path / "output"
    report = build_index(workflow, [path], out)
    assert report["statuses"] == {"single_call_needs_review": 1}
    assert report["linked_action_calls"] == 1 and report["unlinked_action_calls"] == 0
    assert report["training_examples"] == 0 and report["training_use"] == "not_approved"
    encoded = (out / "index.json").read_text(encoding="utf-8")
    assert "PRIVATE_CANARY" not in encoded and "private-source-id" not in encoded


def test_missing_clock_anchor_is_not_guessed(tmp_path):
    with pytest.raises(ValueError, match="TRACE_CLOCK_ANCHOR_REQUIRED"):
        read_calls(sample(tmp_path, anchor=False))


@pytest.mark.parametrize("fault", ["failed", "incomplete"])
def test_failed_or_incomplete_call_is_not_linked_as_valid(tmp_path, fault):
    calls = read_calls(sample(tmp_path, failed=fault == "failed", complete=fault != "incomplete"))
    rows = align_events({"events": [event()]}, calls)
    assert rows[0]["status"] == "trace_failed_or_incomplete"


def test_composite_step_requires_separate_review(tmp_path):
    calls = read_calls(sample(tmp_path))
    second = dict(calls[0], call_key="other", method="click", start_ms=1793145600210, end_ms=1793145600250)
    rows = align_events({"events": [event()]}, calls + [second])
    assert rows[0]["status"] == "composite_needs_review" and len(rows[0]["calls"]) == 2


def test_call_crossing_semantic_boundary_is_ambiguous(tmp_path):
    calls = read_calls(sample(tmp_path))
    step = event()
    step["startedAt"] = "2026-10-28T00:00:00.150Z"
    assert align_events({"events": [step]}, calls)[0]["status"] == "ambiguous_time_boundary"


@pytest.mark.parametrize("target", ["휴대전화 인증", "필수 동의", "로그인", "password", "cookie handoff"])
def test_auth_and_consent_are_not_policy_candidates(tmp_path, target):
    calls = read_calls(sample(tmp_path))
    step = event()
    step["action"]["target"] = target
    row = align_events({"events": [step]}, calls)[0]
    assert row["status"] == "authorization_boundary" and row["calls"] == []


def test_reading_step_with_write_call_is_flagged(tmp_path):
    row = align_events({"events": [event("inspect")]}, read_calls(sample(tmp_path)))[0]
    assert row["status"] == "unexpected_action_in_observation"


def test_failed_step_and_missing_call_stay_unaccepted(tmp_path):
    step = event()
    step["status"] = "failed"
    assert (
        align_events({"events": [step]}, read_calls(sample(tmp_path)))[0]["status"] == "workflow_failed_or_unverified"
    )
    assert align_events({"events": [event()]}, [])[0]["status"] == "no_action_call"


@pytest.mark.parametrize("fault", ["missing_timezone", "reversed", "missing_after", "overlap"])
def test_invalid_step_times_are_not_repaired(tmp_path, fault):
    first, second = event(), event()
    steps = [first]
    if fault == "missing_timezone":
        first["startedAt"] = "2026-10-28T00:00:00.050"
    elif fault == "reversed":
        first["finishedAt"] = "2026-10-27T00:00:00.000Z"
    elif fault == "missing_after":
        first["after"] = None
    else:
        steps.append(second)
    assert align_events({"events": steps}, read_calls(sample(tmp_path)))[-1]["status"] == "invalid_time"


def test_repeated_trace_file_is_rejected(tmp_path):
    path = sample(tmp_path)
    workflow = tmp_path / "workflow.json"
    workflow.write_text(json.dumps({"events": [event()]}), encoding="utf-8")
    with pytest.raises(ValueError, match="DUPLICATE_TRACE"):
        build_index(workflow, [path, path], tmp_path / "out")


def test_call_shared_at_exact_step_boundary_needs_review(tmp_path):
    calls = read_calls(sample(tmp_path))
    calls[0].update(start_ms=1793145600200, end_ms=1793145600200)
    first, second = event(), copy.deepcopy(event())
    first["finishedAt"] = "2026-10-28T00:00:00.200Z"
    second["startedAt"] = first["finishedAt"]
    rows = align_events({"events": [first, second]}, calls)
    assert [r["status"] for r in rows] == ["ambiguous_shared_call"] * 2
