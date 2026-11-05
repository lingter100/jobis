"""모델 출력의 행동·대상 조합과 PC의 typed control 경계를 대조한다. 모델 호출은 없다."""

import asyncio
import json

import httpx
import pytest

from app.ai.web_action_protocol import (
    Observation,
    action_schema,
    action_targets,
    current_confirmed_refs,
    validate_action,
)
from app.ai.web_action_service import Backend, propose


def observed():
    controls = [
        {"tag": "button", "role": "option"},
        {"tag": "input", "role": "combobox", "type": "text"},
        {"tag": "button", "role": "combobox", "readonly": True},
        {"tag": "select", "role": "combobox"},
        {"tag": "input", "role": "textbox", "readonly": True},
        {"tag": "input", "role": "checkbox", "type": "checkbox"},
        {"tag": "input", "role": "", "type": "file"},
        {"tag": "textarea", "role": "textbox", "disabled": True},
        {"tag": "div", "role": "textbox"},
        {"tag": "input", "role": "button", "type": "submit"},
        {"tag": "select", "role": "listbox", "multiple": True},
    ]
    return {"goal": "승인 자료 입력", "history": [], "elements": [
        {"ref": f"e{i}", "name": "공개 필드", **element} for i, element in enumerate(controls)]}


def test_schema_and_validator_allow_only_typed_pairs_and_terminal_null():
    value = observed()
    expected = {"click": [f"e{i}" for i in range(11) if i not in {6, 7}],
                "fill": ["e1", "e8"], "select": ["e1", "e2", "e3"], "check": ["e5"], "upload": ["e6"]}
    assert action_targets(value) == expected
    branches = action_schema(value)["anyOf"]
    for action, refs in expected.items():
        branch = next(part["properties"] for part in branches if part["properties"]["action"].get("const") == action)
        assert branch["element_ref"]["enum"] == refs
        for element in value["elements"]:
            choice = {"action": action, "element_ref": element["ref"]}
            if element["ref"] in refs:
                assert validate_action(choice, value) == choice
            else:
                with pytest.raises(ValueError, match="ACTION_TARGET_INCOMPATIBLE"):
                    validate_action(choice, value)
    for action in ("done", "needs_user_input"):
        assert validate_action({"action": action, "element_ref": None}, value)["element_ref"] is None
        with pytest.raises(ValueError, match="TERMINAL_REF_INVALID"):
            validate_action({"action": action, "element_ref": "e0"}, value)
    assert "anyOf" not in action_schema()  # 동결 평가용 기존 무인자 호출 형태


def test_provider_receives_pair_schema_and_invalid_fill_is_rejected_without_rewrite():
    calls = []

    def handler(request):
        body = json.loads(request.content);calls.append(request.url.path)
        if request.url.path == "/tokenize":
            return httpx.Response(200, json={"count": 100, "max_model_len": 8192})
        schema = body["response_format"]["json_schema"]["schema"]
        fill = next(branch for branch in schema["anyOf"] if branch["properties"]["action"].get("const") == "fill")
        assert "e0" not in fill["properties"]["element_ref"]["enum"]
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": '{"action":"fill","element_ref":"e0"}'}}]})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            with pytest.raises(ValueError, match="ACTION_TARGET_INCOMPATIBLE"):
                await propose(client, Backend("http://127.0.0.1:1/v1", "mock", "synthetic"), Observation.model_validate(observed()))
    asyncio.run(run())
    assert calls == ["/tokenize", "/v1/chat/completions"]


def progress(fields, omitted=0):
    return json.dumps({"event": "verified_progress", "whole_form_complete": False,
                       "fields": fields, "omitted_fields": omitted})


def test_current_confirmed_writes_masked_but_pending_and_omitted_targets_remain():
    value = observed()
    value["history"] = [progress([
        *[{"ref": ref, "status": "confirmed"} for ref in ("e1", "e3", "e5", "e6")],
        {"ref": "e2", "status": "existing_unverified", "selection_pending": True}], omitted=6),
        json.dumps({"event": "verified_action_already_complete", "ref": "e8"})]
    targets = action_targets(value)
    assert targets["fill"] == ["e8"]
    assert targets["select"] == ["e2"]
    assert targets["check"] == targets["upload"] == []
    assert "e5" not in targets["click"]
    assert {"e1", "e2", "e3"} <= set(targets["click"])
    for action, ref in (("fill", "e1"), ("select", "e3"), ("check", "e5"), ("upload", "e6")):
        assert not any(branch["properties"]["action"].get("const") == action
                       and ref in branch["properties"]["element_ref"]["enum"]
                       for branch in action_schema(value)["anyOf"])
        with pytest.raises(ValueError, match="ACTION_TARGET_INCOMPATIBLE"):
            validate_action({"action": action, "element_ref": ref}, value)


@pytest.mark.parametrize("history", [
    ["past plain text", progress([{"ref": "e1", "status": "confirmed"}])],
    ["{"],
    [progress([{"ref": "e1", "status": "confirmed"}, {"ref": "e1", "status": "unprocessed"}])],
    [progress([{"ref": "e999", "status": "confirmed"}])],
    [progress([{"ref": "e1", "status": "confirmed", "selection_pending": True}])],
    [progress([{"ref": "e1", "status": "existing_unverified"}])],
    [progress([], omitted=11)],
])
def test_missing_stale_or_ambiguous_progress_never_hides_current_targets(history):
    value = observed(); value["history"] = history
    assert current_confirmed_refs(value) == set()
    assert action_targets(value) == action_targets(observed())
