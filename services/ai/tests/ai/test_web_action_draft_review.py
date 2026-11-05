"""저장 후보 단계의 엄격한 진입 조건. 실제 모델·브라우저 요청은 없다."""

import copy
import hashlib
import json

import pytest

from app.ai.web_action_formatter import messages_for_model
from app.ai.web_action_protocol import draft_save_review_messages, validate_action


def observation():
    elements = [{"ref": "e0", "tag": "input", "role": "", "name": "Name", "type": "text", "context": "Profile", "stateSha256": "a" * 64},
                {"ref": "e1", "tag": "button", "role": "", "name": "임시저장", "type": "submit", "context": "", "disabled": False}]
    rows = [[*(element.get(key) or "" for key in ("ref", "tag", "role", "name", "context", "type")), element.get("stateSha256")] for element in elements]
    progress = {"event": "verified_progress", "whole_form_complete": False,
                "total": {"observed": 1, "confirmed": 1, "unprocessed": 0, "ambiguous": 0, "unavailable": 0, "existing_unverified": 0, "inactive": 0},
                "records": [{"record": "g0", "approved_fields": 1, "confirmed_fields": 1, "target_not_confirmed": 0}],
                "attachments": {"approved": 0, "confirmed": 0}, "overflow": False, "prior_page_unprocessed": 0,
                "fields": [{"ref": "e0", "status": "confirmed"}], "omitted_fields": 0, "omitted_records": 0, "confirmed_ref_mask": "10",
                "snapshot_sha256": hashlib.sha256(json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()}
    return {"schema_version": "web-action.model-observation.v3", "goal": "Use approved originals and save draft", "history": [json.dumps(progress)],
            "elements": elements, "materials": [{"material_ref": "r0", "kind": "profile", "label": "Name"}],
            "execution_state": {"save_status": "not_requested", "readback_status": "not_checked"}}


def test_completed_snapshot_uses_same_expanded_observation_and_keeps_model_abstention(monkeypatch):
    monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "v3")
    value = observation()
    result = messages_for_model("same-model", value)
    payload = json.loads(result[1]["content"])
    assert payload["phase"] == "draft_save_candidate_review"
    original = json.loads(value["history"][0])
    assert payload["verified_progress"] == {key: original[key] for key in ("total", "prior_page_unprocessed", "overflow", "records", "attachments", "fields", "whole_form_complete")}
    assert len(payload["elements"]) == 2 and payload["elements"][1]["type"] == "submit"
    assert "materials" not in payload
    assert payload["execution_state"]["save_status"] == "not_requested"
    assert validate_action({"action": "needs_user_input", "element_ref": None}, value)["action"] == "needs_user_input"
    assert validate_action({"action": "click", "element_ref": "e1"}, value)["element_ref"] == "e1"


@pytest.mark.parametrize("change", ["stale", "missing_mask", "incomplete", "pending_query", "record", "file", "overflow", "prior", "omitted_record", "disabled", "uncertain_enabled", "duplicate", "final", "consent", "saved"])
def test_uncertain_or_incomplete_scope_keeps_original_phase(change, monkeypatch):
    monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "v3")
    value = observation()
    progress = json.loads(value["history"][0])
    if change == "stale":
        value["elements"][0]["context"] = "Different group"
    elif change == "missing_mask":
        del progress["confirmed_ref_mask"]
    elif change == "incomplete":
        progress["total"]["unprocessed"] = 1
    elif change == "pending_query":
        progress["verified_query_ref_mask"] = "10"
    elif change == "record":
        progress["records"][0]["target_not_confirmed"] = 1
    elif change == "file":
        progress["attachments"]["approved"] = 1
    elif change == "overflow":
        progress["overflow"] = True
    elif change == "prior":
        progress["prior_page_unprocessed"] = 1
    elif change == "omitted_record":
        progress["omitted_records"] = 1
    elif change == "disabled":
        value["elements"][1]["disabled"] = True
    elif change == "uncertain_enabled":
        del value["elements"][1]["disabled"]
    elif change == "duplicate":
        value["elements"].append({**copy.deepcopy(value["elements"][1]), "ref": "e2"})
    elif change in {"final", "consent"}:
        value["elements"][1]["context"] = "최종 제출" if change == "final" else "동의"
    else:
        value["execution_state"]["save_status"] = "requested"
    value["history"] = [json.dumps(progress)]
    assert draft_save_review_messages(value) is None
    assert "phase" not in json.loads(messages_for_model("same-model", value)[1]["content"])
