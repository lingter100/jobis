"""ACK로 묶인 현재 이력의 미완료 선택 단계. 모델·사이트·자료 쓰기는 실행하지 않는다."""

import copy
import hashlib
import json

import pytest

from app.ai.web_action_formatter import messages_for_model
from app.ai.web_action_observation import normalize
from app.ai.web_action_protocol import (
    action_schema,
    action_targets,
    draft_save_review_messages,
    pending_record_selection_refs,
    pending_record_selection_review_messages,
    pending_unbound_selection_refs,
    validate_action,
)


def freeze(value, progress):
    rows = [[*(element.get(key) or "" for key in ("ref", "tag", "role", "name", "context", "type")),
             element.get("stateSha256")] for element in value["elements"]]
    progress["snapshot_sha256"] = hashlib.sha256(json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
    value["history"] = [json.dumps(progress)]


def observation():
    elements = [{"ref": f"e{i}", "tag": "input", "role": "textbox", "type": "text", "name": f"자료 속성 {i}",
                 "context": "등록 이력", "stateSha256": str(i) * 64, "disabled": False} for i in range(5)]
    elements[0].update(role="combobox", readonly=True)
    elements[4].update(type="file", role="", name="첨부")
    elements += [{"ref": "e5", "tag": "button", "name": "추가", "disabled": False},
                 {"ref": "e6", "tag": "button", "name": "삭제", "disabled": False},
                 {"ref": "e7", "tag": "button", "name": "임시저장", "disabled": False}]
    progress = {"event": "verified_progress", "whole_form_complete": False,
                "total": {"observed": 5, "confirmed": 4, "unprocessed": 1, "existing_unverified": 0,
                          "ambiguous": 0, "unavailable": 0, "inactive": 0},
                "records": [{"record": "g0", "approved_fields": 4, "confirmed_fields": 3, "target_not_confirmed": 1}],
                "attachments": {"approved": 1, "confirmed": 1}, "overflow": False, "prior_page_unprocessed": 0,
                "omitted_fields": 0, "omitted_records": 0, "confirmed_ref_mask": "01111000",
                "fields": [{"ref": f"e{i}", "status": "unprocessed" if i == 0 else "confirmed",
                            **({"scope": "s0", "record": "g0"} if i < 4 else {})} for i in range(5)]}
    value = {"schema_version": "web-action.model-observation.v3", "goal": "승인 이력 입력·임시저장", "elements": elements,
             "materials": [{"material_ref": "r0", "kind": "profile", "label": "승인 자료의 속성 [승인 이력 묶음 g0]"}],
             "target": {"company": None, "position": None, "posting": None},
             "execution_state": {"save_status": "not_requested", "readback_status": "not_checked"}}
    freeze(value, progress)
    return value


def test_bound_pending_select_preserves_all_observation_and_model_abstention(monkeypatch):
    monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "v3")
    value = observation()
    before = copy.deepcopy(value)
    assert pending_record_selection_refs(value) == ("e0",)
    result = messages_for_model("same-model", value)
    payload = json.loads(result[1]["content"])
    assert payload["phase"] == "pending_record_selection_review"
    assert payload["eligible_selection_refs"] == ["e0"]
    expanded = normalize(value)
    assert all(payload[key] == expanded[key] for key in expanded)
    assert len(payload["elements"]) == 8
    assert action_targets(value)["select"] == ["e0"]
    assert all(not refs for action, refs in action_targets(value).items() if action != "select")
    assert validate_action({"action": "select", "element_ref": "e0"}, value)["action"] == "select"
    assert validate_action({"action": "needs_user_input", "element_ref": None}, value)["action"] == "needs_user_input"
    assert action_schema(value)["anyOf"][-1]["properties"]["action"]["enum"] == ["needs_user_input"]
    assert value == before


@pytest.mark.parametrize("action,ref", [("click", "e5"), ("click", "e6"), ("click", "e7"),
    ("fill", "e0"), ("select", "e1"), ("upload", "e4"), ("done", None)])
def test_phase_response_is_checked_even_if_model_ignores_schema(action, ref):
    with pytest.raises(ValueError, match="ACTION_(TARGET|PHASE)_INCOMPATIBLE"):
        validate_action({"action": action, "element_ref": ref}, observation())


@pytest.mark.parametrize("change", ["no_progress", "no_mask", "stale", "mask_mismatch", "overflow", "prior", "omitted_field", "omitted_record",
    "count", "negative", "bool_count", "record_count", "duplicate_record", "unknown_record", "no_scope", "no_sibling", "contradictory_scope",
    "pending_attachment", "unobserved_field", "missing_field", "missing_selection_pending", "ambiguous", "unavailable", "inactive",
    "not_select", "multiple", "disabled", "sensitive", "save_requested", "readback_checked", "invalid_query_mask", "malformed_group", "missing_pending_state"])
def test_unproven_scope_keeps_general_phase_without_automatic_repair(change):
    value = observation()
    progress = json.loads(value["history"][0])
    if change == "no_progress":
        value["history"] = []
    elif change == "no_mask":
        del progress["confirmed_ref_mask"]
    elif change == "stale":
        value["elements"][0]["context"] = "다른 관찰"
    elif change == "mask_mismatch":
        progress["confirmed_ref_mask"] = "11111000"
    elif change in {"overflow", "prior", "omitted_field", "omitted_record"}:
        key = {"overflow": "overflow", "prior": "prior_page_unprocessed", "omitted_field": "omitted_fields", "omitted_record": "omitted_records"}[change]
        progress[key] = True if change == "overflow" else 1
    elif change in {"count", "negative", "bool_count"}:
        progress["total"]["observed"] = {"count": 6, "negative": -1, "bool_count": True}[change]
    elif change == "record_count":
        progress["records"][0]["confirmed_fields"] = 4
    elif change == "duplicate_record":
        progress["records"] *= 2
    elif change == "unknown_record":
        progress["fields"][0]["record"] = "g9"
    elif change == "no_scope":
        del progress["fields"][0]["scope"]
    elif change == "no_sibling":
        progress["fields"][0]["scope"] = "s9"
    elif change == "contradictory_scope":
        progress["fields"][1]["record"] = "g9"
    elif change == "pending_attachment":
        progress["attachments"]["confirmed"] = 0
    elif change == "unobserved_field":
        value["elements"].append({**value["elements"][1], "ref": "e8"})
        progress["confirmed_ref_mask"] += "0"
    elif change == "missing_field":
        progress["fields"].pop()
    elif change in {"missing_selection_pending", "ambiguous", "unavailable", "inactive"}:
        status = "existing_unverified" if change == "missing_selection_pending" else change
        progress["fields"][0]["status"] = status
        progress["total"]["unprocessed"] = 0
        progress["total"][status] = 1
    elif change in {"not_select", "multiple", "disabled", "sensitive"}:
        if change == "not_select":
            value["elements"][0].update(role="textbox", readonly=False)
        elif change == "sensitive":
            value["elements"][0]["name"] = "verification code"
        else:
            value["elements"][0][change] = True
    elif change == "save_requested":
        value["execution_state"]["save_status"] = "requested"
    elif change == "readback_checked":
        value["execution_state"]["readback_status"] = "verified"
    elif change == "malformed_group":
        progress["fields"][1]["record"] = ["g0"]
    elif change == "missing_pending_state":
        del value["elements"][0]["stateSha256"]
    else:
        progress["verified_query_ref_mask"] = "10000000"  # readonly는 검증된 입력 검색어가 아니다.
    if change != "no_progress":
        if change == "stale":
            value["history"] = [json.dumps(progress)]
        else:
            freeze(value, progress)
    assert pending_record_selection_refs(value) is None
    assert pending_record_selection_review_messages(value) is None


def test_existing_unverified_requires_explicit_pending_selection_and_native_select_is_supported():
    value = observation()
    progress = json.loads(value["history"][0])
    progress["fields"][0].update(status="existing_unverified", selection_pending=True)
    progress["total"].update(unprocessed=0, existing_unverified=1)
    value["elements"][0].update(tag="select", role="", readonly=False)
    freeze(value, progress)
    assert pending_record_selection_refs(value) == ("e0",)
    assert action_targets(value)["select"] == ["e0"]


def test_attachment_in_same_dom_group_is_counted_separately_from_profile_record():
    value = observation()
    progress = json.loads(value["history"][0])
    progress["fields"][4].update(scope="s0", record="g0")
    freeze(value, progress)
    assert pending_record_selection_refs(value) == ("e0",)
    # 파일 ACK 하나만 같은 그룹에 있고 profile ACK는 다른 그룹이면 행 바인딩 근거가 부족하다.
    for field in progress["fields"][1:4]:
        field["scope"] = "s1"
    freeze(value, progress)
    assert pending_record_selection_refs(value) is None


def unbound_observation():
    value = observation()
    progress = json.loads(value["history"][0])
    for field in progress["fields"]:
        field.pop("scope", None)
        field.pop("record", None)
    freeze(value, progress)
    return value


def test_unbound_complete_snapshot_proposes_selection_without_claiming_record_binding(monkeypatch):
    monkeypatch.setenv("WEB_ACTION_MODEL_FORMAT", "v3")
    value = unbound_observation()
    before = copy.deepcopy(value)
    assert pending_record_selection_refs(value) is None
    assert pending_unbound_selection_refs(value) == ("e0",)
    payload = json.loads(messages_for_model("same-model", value)[1]["content"])
    assert payload["phase"] == "unbound_pending_selection_review"
    assert all(payload[key] == normalize(value)[key] for key in normalize(value))
    assert all("record" not in field for field in payload["verified_progress"]["fields"])
    assert action_targets(value)["select"] == ["e0"]
    assert not action_targets(value)["click"]
    assert validate_action({"action": "needs_user_input", "element_ref": None}, value)
    for action, ref in [("click", "e7"), ("click", "e5"), ("fill", "e1"), ("upload", "e4"), ("done", None)]:
        with pytest.raises(ValueError, match="ACTION_(TARGET|PHASE)_INCOMPATIBLE"):
            validate_action({"action": action, "element_ref": ref}, value)
    assert value == before


@pytest.mark.parametrize("change", ["scope", "record", "stale", "mask", "missing", "extra", "pending_file",
    "overflow", "prior", "omitted", "counts", "unverified", "not_readonly", "disabled", "multiple", "missing_state", "save", "recovery"])
def test_unbound_selection_does_not_infer_missing_or_contradictory_evidence(change):
    value = unbound_observation()
    progress = json.loads(value["history"][0])
    if change in {"scope", "record"}: progress["fields"][1][change] = "s0" if change == "scope" else "g0"
    elif change == "stale": value["elements"][0]["context"] = "다른 화면"
    elif change == "mask": progress["confirmed_ref_mask"] = "11111000"
    elif change == "missing": progress["fields"].pop()
    elif change == "extra":
        value["elements"].append({**value["elements"][1], "ref": "e8"})
        progress["confirmed_ref_mask"] += "0"
    elif change == "pending_file": progress["attachments"]["confirmed"] = 0
    elif change == "overflow": progress["overflow"] = True
    elif change == "prior": progress["prior_page_unprocessed"] = 1
    elif change == "omitted": progress["omitted_fields"] = 1
    elif change == "counts": progress["total"]["confirmed"] = 3
    elif change == "unverified":
        progress["fields"][0]["status"] = "existing_unverified"
        progress["total"].update(unprocessed=0, existing_unverified=1)
    elif change == "not_readonly": value["elements"][0]["readonly"] = False
    elif change in {"disabled", "multiple"}: value["elements"][0][change] = True
    elif change == "missing_state": del value["elements"][0]["stateSha256"]
    elif change == "save": value["execution_state"]["save_status"] = "requested"
    elif change == "recovery": progress["input_scope"] = "remaining_after_protocol_recovery"
    if change == "stale": value["history"] = [json.dumps(progress)]
    else: freeze(value, progress)
    assert pending_unbound_selection_refs(value) is None


@pytest.mark.parametrize("phase", ["selection", "draft"])
@pytest.mark.parametrize("change", [None, "missing_scope", "extra_source", "verified_dom", "transfer", "negative", "bool_count"])
def test_recovery_scope_metadata_is_preserved_without_claiming_new_dom_inputs(phase, change):
    value = observation()
    progress = json.loads(value["history"][0])
    if phase == "draft":
        progress["fields"][0]["status"] = "confirmed"
        progress["total"].update(confirmed=5, unprocessed=0)
        progress["records"][0].update(confirmed_fields=4, target_not_confirmed=0)
        progress["confirmed_ref_mask"] = "11111000"
    recovery = {"staged_fields": 3, "staged_files": 1, "current_dom_verified": False, "file_transfers": 0}
    progress.update(input_scope="remaining_after_protocol_recovery", protocol_recovery=recovery)
    if change == "missing_scope":
        del progress["input_scope"]
    elif change == "extra_source":
        recovery["source"] = "not-allowed"
    elif change == "verified_dom":
        recovery["current_dom_verified"] = True
    elif change == "transfer":
        recovery["file_transfers"] = 1
    elif change == "negative":
        recovery["staged_fields"] = -1
    elif change == "bool_count":
        recovery["staged_files"] = True
    freeze(value, progress)
    before = copy.deepcopy(value)
    result = (pending_record_selection_review_messages if phase == "selection" else draft_save_review_messages)(value)
    if change is None:
        payload = json.loads(result[1]["content"])
        assert payload["verified_progress"]["input_scope"] == "remaining_after_protocol_recovery"
        assert payload["verified_progress"]["protocol_recovery"] == recovery
        assert payload["verified_progress"]["total"] == progress["total"]  # 복구3+1을 DOM 확인 수에 합산하지 않는다.
    else:
        assert result is None
    assert value == before


def recovery_only_observation():
    value = observation()
    value["elements"] = [value["elements"][0], *value["elements"][5:]]
    progress = json.loads(value["history"][0])
    progress["fields"] = [{"ref": "e0", "status": "unprocessed", "scope": "s0"}]
    progress["total"].update(observed=1, confirmed=0, unprocessed=1)
    progress["records"][0].update(approved_fields=1, confirmed_fields=0, target_not_confirmed=1)
    progress["attachments"] = {"approved": 0, "confirmed": 0}
    progress["confirmed_ref_mask"] = "0000"
    progress["input_scope"] = "remaining_after_protocol_recovery"
    progress["protocol_recovery"] = {"staged_fields": 3, "staged_files": 1, "current_dom_verified": False, "file_transfers": 0}
    freeze(value, progress)
    return value


def test_recovery_only_remaining_control_keeps_staged_values_separate_and_requires_model_choice():
    value = recovery_only_observation()
    value["materials"] = [{"material_ref": f"r{i}", "kind": "profile" if i < 4 else "file", "label": f"승인 속성 {i}"} for i in range(5)]
    before = copy.deepcopy(value)
    assert pending_record_selection_refs(value) == ("e0",)
    payload = json.loads(pending_record_selection_review_messages(value)[1]["content"])
    assert payload["phase"] == "recovery_pending_selection_review"
    assert payload["verified_progress"]["total"]["confirmed"] == 0
    assert payload["verified_progress"]["protocol_recovery"]["staged_fields"] == 3
    assert payload["material_catalog_scope"] == "original_approved_scope"
    assert payload["materials"] == normalize(value)["materials"] and len(payload["materials"]) == 5
    assert len(payload["elements"]) == 4
    assert action_targets(value)["select"] == ["e0"] and action_targets(value)["click"] == []
    assert validate_action({"action": "needs_user_input", "element_ref": None}, value)["action"] == "needs_user_input"
    with pytest.raises(ValueError, match="ACTION_PHASE_INCOMPATIBLE"):
        validate_action({"action": "done", "element_ref": None}, value)
    assert value == before


@pytest.mark.parametrize("change", ["no_recovery", "no_file_proof", "stale", "missing_mask", "fake_confirmed", "extra_control",
    "not_readonly", "missing_state", "other_record", "malformed_record", "record_count", "prior", "omitted", "pending_file"])
def test_recovery_only_phase_requires_exact_remaining_scope_and_original_snapshot(change):
    value = recovery_only_observation()
    progress = json.loads(value["history"][0])
    if change == "no_recovery":
        del progress["input_scope"]
        del progress["protocol_recovery"]
    elif change == "no_file_proof":
        progress["protocol_recovery"]["staged_files"] = 0
    elif change == "stale":
        value["elements"][0]["context"] = "changed"
    elif change == "missing_mask":
        del progress["confirmed_ref_mask"]
    elif change == "fake_confirmed":
        progress["confirmed_ref_mask"] = "1000"
    elif change == "extra_control":
        value["elements"].append({**value["elements"][0], "ref": "e8"})
        progress["confirmed_ref_mask"] += "0"
    elif change == "not_readonly":
        value["elements"][0]["readonly"] = False
    elif change == "missing_state":
        del value["elements"][0]["stateSha256"]
    elif change in {"other_record", "malformed_record"}:
        progress["fields"][0]["record"] = "g1" if change == "other_record" else ["g0"]
    elif change == "record_count":
        progress["records"][0]["approved_fields"] = 2
    elif change == "prior":
        progress["prior_page_unprocessed"] = 1
    elif change == "omitted":
        progress["omitted_fields"] = 1
    else:
        progress["attachments"]["approved"] = 1
    if change == "stale":
        value["history"] = [json.dumps(progress)]
    else:
        freeze(value, progress)
    assert pending_record_selection_refs(value) is None
