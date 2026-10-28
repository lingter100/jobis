import asyncio
import json

import pytest

from modeling.question_navigation.workflow_capture import WorkflowRecorder


def test_steps_keep_before_after_and_failure_without_marking_training_ready(tmp_path):
    state = {"value": "old"}

    async def observe(_):
        return dict(state)

    async def fill():
        # 실행 전 기록이 이미 쓰였는지 확인한다.
        raw = json.loads((tmp_path / "workflow.json").read_text())
        assert raw["events"][-1]["status"] == "running"
        state["value"] = "new"

    async def fail():
        raise RuntimeError("PRIVATE_ERROR_CANARY")

    async def scenario():
        recorder = WorkflowRecorder(None, tmp_path, "synthetic", "form", observe)
        await recorder.step({"kind": "fill", "material_ref": "profile.name"}, fill)
        with pytest.raises(RuntimeError):
            await recorder.step({"kind": "observe"}, fail)

    asyncio.run(scenario())
    raw = json.loads((tmp_path / "workflow.json").read_text())
    first, second = raw["events"]
    assert first["before"]["value"] == "old" and first["after"]["value"] == "new"
    assert second["status"] == "failed" and second["error_type"] == "RuntimeError"
    assert "PRIVATE_ERROR_CANARY" not in json.dumps(raw)
    assert raw["training_use"] == "not_approved"


def test_unobserved_result_never_marked_completed_and_unknown_action_not_run(tmp_path):
    calls = 0
    ran = False

    async def observe(_):
        nonlocal calls
        calls += 1
        if calls > 1:
            raise TimeoutError()
        return {"visible": True}

    async def operation():
        nonlocal ran
        ran = True

    async def scenario():
        recorder = WorkflowRecorder(None, tmp_path, "synthetic", "form", observe)
        with pytest.raises(ValueError, match="UNSUPPORTED"):
            await recorder.step({"kind": "submit"}, operation)
        assert not ran
        with pytest.raises(TimeoutError):
            await recorder.step({"kind": "fill"}, operation)

    asyncio.run(scenario())
    raw = json.loads((tmp_path / "workflow.json").read_text())
    assert ran and raw["events"][0]["status"] == "unverified"
    assert raw["events"][0]["after"] is None
