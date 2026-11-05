"""모델 출력의 행동·대상 조합과 PC의 typed control 경계를 대조한다. 모델 호출은 없다."""

import asyncio
import hashlib
import json

import httpx
import pytest

from app.ai.web_action_protocol import (
    Observation,
    action_schema,
    action_targets,
    current_confirmed_refs,
    current_verified_query_refs,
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
    expected = {"click": [f"e{i}" for i in range(11) if i not in {6, 7, 9}],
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


def snapshot_fingerprint(value):
    rows = [[*(element.get(key) or "" for key in ("ref", "tag", "role", "name", "context", "type")),
             element.get("stateSha256")] for element in value["elements"]]
    return hashlib.sha256(json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def compact_observed():
    value = observed()
    for element in value["elements"]:
        element["stateSha256"] = "a" * 64
    payload = json.loads(progress([{"ref": "e2", "status": "existing_unverified", "selection_pending": True}], omitted=10))
    payload.update(confirmed_ref_mask="01000110100", snapshot_sha256=snapshot_fingerprint(value))
    value["history"] = [json.dumps(payload, ensure_ascii=False)]
    return value, payload


def test_complete_snapshot_mask_preserves_confirmed_refs_omitted_from_verbose_progress():
    value, _ = compact_observed()
    assert current_confirmed_refs(value) == {"e1", "e5", "e6", "e8"}
    assert action_targets(value)["fill"] == []
    assert action_targets(value)["select"] == ["e2", "e3"]  # 선택 미확인은 제외하지 않는다.
    assert action_targets(value)["upload"] == []


@pytest.mark.parametrize("change", ["short", "invalid_bit", "hash", "partial", "missing_state", "changed_context", "changed_state", "pending", "conflict", "duplicate"])
def test_compact_mask_must_match_current_snapshot_and_listed_status(change):
    value, payload = compact_observed()
    if change == "short": payload["confirmed_ref_mask"] = "1"
    elif change == "invalid_bit": payload["confirmed_ref_mask"] = "x" * len(value["elements"])
    elif change == "hash": payload["snapshot_sha256"] = "0" * 64
    elif change == "partial": del payload["snapshot_sha256"]
    elif change == "missing_state": del value["elements"][1]["stateSha256"]
    elif change == "changed_context": value["elements"][1]["context"] = "다른 페이지의 같은 ref"
    elif change == "changed_state": value["elements"][1]["stateSha256"] = "b" * 64
    elif change == "pending": payload["fields"].append({"ref": "e1", "status": "confirmed", "selection_pending": True})
    elif change == "conflict": payload["fields"].append({"ref": "e3", "status": "confirmed"})
    elif change == "duplicate": value["elements"][2]["ref"] = "e1"
    value["history"] = [json.dumps(payload, ensure_ascii=False)]
    assert current_confirmed_refs(value) == set()


def query_observed():
    value, payload = compact_observed()
    payload.update(confirmed_ref_mask="00000110100", verified_query_ref_mask="01000000000",
                   fields=[{"ref": "e1", "status": "existing_unverified", "selection_pending": True}])
    value["history"] = [json.dumps(payload, ensure_ascii=False)]
    return value, payload


def test_approved_current_query_masks_only_fill_without_promoting_option_completion():
    value, payload = query_observed()
    assert current_verified_query_refs(value) == {"e1"}
    assert "e1" not in current_confirmed_refs(value)
    assert "e1" not in action_targets(value)["fill"]
    for action, ref in (("select", "e1"), ("click", "e1"), ("click", "e0")):
        assert validate_action({"action": action, "element_ref": ref}, value)["element_ref"] == ref
    with pytest.raises(ValueError, match="ACTION_TARGET_INCOMPATIBLE"):
        validate_action({"action": "fill", "element_ref": "e1"}, value)
    payload["fields"] = []; payload["omitted_fields"] = 11
    value["history"] = [json.dumps(payload)]
    assert current_verified_query_refs(value) == {"e1"}  # 상세 축약은 현재 ACK bitmap을 삭제하지 않는다.


@pytest.mark.parametrize("change", ["absent", "wrong_length", "invalid_bit", "stale", "overlap", "non_combo", "readonly", "disabled", "unprocessed", "not_pending", "missing_state", "old_history"])
def test_unapproved_or_changed_query_cannot_supply_fill_mask(change):
    value, payload = query_observed()
    if change == "absent": del payload["verified_query_ref_mask"]
    elif change == "wrong_length": payload["verified_query_ref_mask"] = "1"
    elif change == "invalid_bit": payload["verified_query_ref_mask"] = "x" * 11
    elif change == "stale": payload["snapshot_sha256"] = "0" * 64
    elif change == "overlap": payload["confirmed_ref_mask"] = "01000110100"
    elif change == "non_combo": value["elements"][1]["role"] = "textbox"
    elif change == "readonly": value["elements"][1]["readonly"] = True
    elif change == "disabled": value["elements"][1]["disabled"] = True
    elif change == "unprocessed": payload["fields"][0]["status"] = "unprocessed"
    elif change == "not_pending": payload["fields"][0]["selection_pending"] = False
    elif change == "missing_state": del value["elements"][1]["stateSha256"]
    if change in {"non_combo", "readonly", "disabled", "missing_state"}:
        payload["snapshot_sha256"] = snapshot_fingerprint(value)
    value["history"] = [json.dumps(payload)]
    if change == "old_history": value["history"].insert(0, "past action")
    assert current_verified_query_refs(value) == set()
    if change == "absent": assert "e1" in action_targets(value)["fill"]
