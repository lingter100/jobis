import copy

import pytest
from pydantic import ValidationError

from app.ai.form_contract import FormContext, FormRequest, form_sha256
from tests.ai.form_fixtures import case


def test_contract_preserves_false_zero_and_missing_minimum():
    data, _ = case()
    f = data["snapshot"]["fields"][0]
    f["required"]["value"] = False
    f["length"]["count_spaces"] = False
    f["length"]["min_length"] = None
    f["length"]["max_length"] = 0
    parsed = FormRequest.model_validate(data).snapshot.fields[0]
    assert parsed.required.value is False
    assert parsed.length.max_length == 0 and parsed.length.min_length is None
    assert parsed.length.count_spaces is False


@pytest.mark.parametrize("key,value", [("min_length", True), ("max_length", "500"), ("count_spaces", 1)])
def test_limits_do_not_coerce_types(key, value):
    data, _ = case()
    data["snapshot"]["fields"][0]["length"][key] = value
    with pytest.raises(ValidationError):
        FormRequest.model_validate(data)


@pytest.mark.parametrize(
    "change",
    [
        "duplicate_field",
        "duplicate_evidence",
        "unknown_ref",
        "private_owner",
        "inverted_limits",
        "complete_unread",
        "known_without_value",
        "extra_answer",
    ],
)
def test_inconsistent_or_unsafe_contracts_are_rejected(change):
    data, _ = case()
    s = data["snapshot"]
    if change == "duplicate_field":
        s["fields"].append(copy.deepcopy(s["fields"][0]))
    elif change == "duplicate_evidence":
        s["evidence"].append(copy.deepcopy(s["evidence"][0]))
    elif change == "unknown_ref":
        s["fields"][0]["required"]["evidence_refs"] = ["other-form-evidence"]
    elif change == "private_owner":
        s["owner_id"] = None
    elif change == "inverted_limits":
        s["fields"][0]["length"]["min_length"] = 501
    elif change == "complete_unread":
        s["unread_reasons"] = ["next-page-unread"]
    elif change == "known_without_value":
        s["fields"][0]["required"]["value"] = None
    else:
        s["fields"][0]["answer"] = "개인 입력값은 이 계약에 포함하지 않는다"
    with pytest.raises(ValidationError):
        FormRequest.model_validate(data)


def test_current_revision_and_hash_are_a_pair():
    _, ctx = case()
    ctx["current_form_revision"] = None
    with pytest.raises(ValidationError):
        FormContext.model_validate(ctx)


def test_snapshot_hash_binds_branch_limits_visibility_and_time():
    data, _ = case()
    snap = data["snapshot"]
    original = form_sha256(snap)
    for key, value in [
        ("branch_ref", "experienced"),
        ("observed_at", "2026-10-23T13:59:00+09:00"),
        ("owner_id", "another-owner"),
        ("form_revision", "form-v2"),
    ]:
        changed = copy.deepcopy(snap)
        changed[key] = value
        assert form_sha256(changed) != original
    changed = copy.deepcopy(snap)
    changed["fields"][0]["length"]["max_length"] = 400
    assert form_sha256(changed) != original
    changed = copy.deepcopy(snap)
    changed["content_sha256"] = "f" * 64
    assert form_sha256(changed) == original
