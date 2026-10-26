import builtins
import json
import socket
import subprocess
from copy import deepcopy
from datetime import datetime

import pytest

from app.ai.field_mapping import map_fields
from app.ai.field_mapping_contract import material_sha256
from tests.ai.form_fixtures import NOW, field
from tests.ai.mapping_fixtures import mapping_case, refresh


def run(request, context):
    return map_fields(request, context, now=NOW)


def row(result, ref="essay-1"):
    return next(r for r in result["fields"] if r["field_ref"] == ref)


def test_values_provenance_and_input_unchanged():
    request, context = mapping_case()
    before = deepcopy((request, context))
    result = run(request, context)
    assert result["status"] == "ready_for_review"
    assert result["mapping_complete"]
    assert row(result)["value"] == request["materials"][0]["value"]
    assert row(result)["source"]["sha256"] == context["materials"][0]["sha256"]
    assert row(result, "resume")["file"] == request["materials"][2]["file"]
    assert row(result, "name")["source"]["evidence_refs"] == ["synthetic-source-name-1"]
    assert (request, context) == before
    assert all(result[k] is False for k in ["input_authorized", "submission_allowed", "training_allowed"])
    assert run(request, context) == result


@pytest.mark.parametrize(
    "change,status,code",
    [
        (lambda r, c: c["form"].update(principal_id="other"), "forbidden", "APPLICATION_ACCESS_DENIED"),
        (lambda r, c: c["form"].update(current_form_revision="new"), "stale_form", "FORM_VERSION_CHANGED"),
        (lambda r, c: r["materials"][2].update(owner_id="other"), "forbidden", "MATERIAL_ACCESS_DENIED"),
        (lambda r, c: c["materials"].pop(), "forbidden", "MATERIAL_ACCESS_DENIED"),
        (lambda r, c: c["materials"][0].update(revision="new"), "stale_material", "MATERIAL_VERSION_CHANGED"),
        (lambda r, c: r["materials"][1].update(value="tampered-private"), "stale_material", "MATERIAL_HASH_CHANGED"),
        (lambda r, c: r["materials"][2]["file"].update(size_bytes=10), "stale_material", "MATERIAL_HASH_CHANGED"),
        (lambda r, c: r["bindings"][1].update(field_ref="old-field"), "failed", "FIELD_REF_UNKNOWN"),
        (lambda r, c: c["verified_bindings"][1].update(field_ref="old-field"), "failed", "REVIEW_BINDING_MISMATCH"),
        (lambda r, c: c["length_policies"][0].update(field_ref="name"), "failed", "COUNTING_FIELD_MISMATCH"),
    ],
)
def test_rejected_input_never_projects_any_values(change, status, code):
    request, context = mapping_case()
    change(request, context)
    result = run(request, context)
    assert result["status"] == status
    assert result["issues"] == [code]
    assert result["fields"] == []
    assert not result["mapping_complete"]
    assert "합성 사용자" not in json.dumps(result, ensure_ascii=False)


def test_unbound_unauthorized_material_also_denied():
    request, context = mapping_case()
    request["bindings"].pop()
    context["materials"].pop()
    assert run(request, context)["status"] == "forbidden"


@pytest.mark.parametrize("value", [0, False, "001234", "  원문 유지\n"])
def test_scalar_values_are_not_coerced_trimmed_or_treated_as_missing(value):
    request, context = mapping_case()
    request["materials"][1]["value"] = value
    refresh(request, context)
    actual = row(run(request, context), "name")
    assert actual["status"] == "mapped"
    assert actual["value"] == value and type(actual["value"]) is type(value)


@pytest.mark.parametrize("required", [True, False])
@pytest.mark.parametrize("empty", [None, "", " \n\t", "no-binding"])
def test_missing_required_and_optional_are_distinct(required, empty):
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"][1]["required"]["value"] = required
    if empty == "no-binding":
        request["bindings"][1]["material_refs"] = []
    else:
        request["materials"][1]["value"] = empty
    refresh(request, context)
    result = run(request, context)
    assert row(result, "name")["status"] == ("missing" if required else "optional_empty")
    assert result["mapping_complete"] is (not required)


def test_conflicting_candidates_not_chosen_even_if_values_equal():
    request, context = mapping_case()
    other = deepcopy(request["materials"][1])
    other["material_ref"] = "other-name"
    request["materials"].append(other)
    request["bindings"][1]["material_refs"].append("other-name")
    refresh(request, context)
    actual = row(run(request, context), "name")
    assert actual["status"] == "conflicting"
    assert actual["value"] is None


@pytest.mark.parametrize("unverified", ["pair", "field", "evidence"])
def test_semantic_verification_is_required(unverified):
    request, context = mapping_case()
    if unverified == "pair":
        context["verified_bindings"] = []
    elif unverified == "field":
        context["form"]["verified_field_refs"] = []
    else:
        context["form"]["verified_evidence_refs"] = []
    result = run(request, context)
    assert not result["mapping_complete"]
    assert all(r["value"] is None and r["file"] is None for r in result["fields"])


def test_material_kind_mismatch():
    request, context = mapping_case()
    request["bindings"][0]["material_refs"] = ["name-1"]
    context["verified_bindings"].append({"field_ref": "essay-1", "material_ref": "name-1"})
    assert row(run(request, context))["issues"] == ["MATERIAL_KIND_MISMATCH"]


@pytest.mark.parametrize("key,value", [("form_revision", "old"), ("form_sha256", "b" * 64), ("field_ref", "other")])
def test_old_answer_is_never_moved_by_label_or_order(key, value):
    request, context = mapping_case()
    material = request["materials"][0]
    material["answer_binding"][key] = value
    context["materials"][0]["sha256"] = material_sha256(material)
    actual = row(run(request, context))
    assert actual["issues"] == ["ANSWER_BINDING_CHANGED"] and actual["value"] is None


def test_other_application_answer_not_reused():
    request, context = mapping_case()
    material = request["materials"][0]
    material["answer_application_ref"] = "other-application"
    context["materials"][0]["sha256"] = material_sha256(material)
    assert row(run(request, context))["issues"] == ["ANSWER_BINDING_CHANGED"]


@pytest.mark.parametrize(
    "mode,unit,encoding,expected",
    [
        ("unicode_code_points", "characters", None, 4),
        ("utf16_code_units", "characters", None, 5),
        ("utf8_bytes", "bytes", "utf-8", 9),
    ],
)
def test_exact_unicode_units_and_inclusive_limit(mode, unit, encoding, expected):
    request, context = mapping_case()
    request["materials"][0]["value"] = "가😀 A"
    rule = request["form"]["snapshot"]["fields"][0]["length"]
    rule.update(unit=unit, encoding=encoding, min_length=expected, max_length=expected)
    context["length_policies"][0]["mode"] = mode
    refresh(request, context)
    actual = row(run(request, context))
    assert actual["status"] == "mapped" and actual["measured_length"] == expected
    rule["max_length"] = expected - 1
    rule["min_length"] = 0
    refresh(request, context)
    actual = row(run(request, context))
    assert actual["issues"] == ["LENGTH_OUT_OF_RANGE"] and actual["value"] is None


@pytest.mark.parametrize("policy,expected", [("exclude_ascii_space", 4), ("exclude_unicode_whitespace", 2)])
def test_whitespace_rules_do_not_modify_original(policy, expected):
    request, context = mapping_case()
    value = "가 \t\n나"
    request["materials"][0]["value"] = value
    request["form"]["snapshot"]["fields"][0]["length"]["count_spaces"] = False
    context["length_policies"][0]["whitespace"] = policy
    refresh(request, context)
    actual = row(run(request, context))
    assert actual["measured_length"] == expected and actual["value"] == value


@pytest.mark.parametrize(
    "change,issue",
    [
        (lambda r, c: c.update(length_policies=[]), "COUNTING_POLICY_UNVERIFIED"),
        (lambda r, c: r["form"]["snapshot"]["fields"][0]["length"].update(unit="words"), "COUNTING_POLICY_MISMATCH"),
        (lambda r, c: c["length_policies"][0].update(mode="utf8_bytes"), "COUNTING_POLICY_MISMATCH"),
        (lambda r, c: c["length_policies"][0].update(whitespace="exclude_ascii_space"), "COUNTING_POLICY_MISMATCH"),
    ],
)
def test_counting_rule_never_guessed(change, issue):
    request, context = mapping_case()
    change(request, context)
    refresh(request, context)
    assert row(run(request, context))["issues"] == [issue]


def test_unsupported_byte_encoding():
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"][0]["length"].update(unit="bytes", encoding="EUC-KR")
    context["length_policies"][0]["mode"] = "utf8_bytes"
    refresh(request, context)
    assert row(run(request, context))["issues"] == ["COUNTING_POLICY_MISMATCH"]


def test_explicit_unlimited_needs_no_count_policy():
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"][0]["length"].update(
        state="unlimited",
        min_length=None,
        max_length=None,
        unit=None,
        count_spaces=None,
        encoding=None,
        counting_rule=None,
    )
    context["length_policies"] = []
    refresh(request, context)
    assert row(run(request, context))["status"] == "mapped"


@pytest.mark.parametrize(
    "extension,size,issue",
    [
        ("PDF", 1_000_000, None),
        ("pdf", 1_000_001, "FILE_SIZE_NOT_ALLOWED"),
        ("pdf", 0, "FILE_SIZE_NOT_ALLOWED"),
        ("exe", 1000, "FILE_EXTENSION_NOT_ALLOWED"),
    ],
)
def test_attachment_limits_on_verified_metadata(extension, size, issue):
    request, context = mapping_case()
    request["materials"][2]["file"].update(extension=extension, size_bytes=size)
    refresh(request, context)
    actual = row(run(request, context), "resume")
    assert actual["issues"] == ([issue] if issue else [])
    assert (actual["file"] is None) == bool(issue)


def test_consent_never_auto_filled_even_with_verified_true():
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"][1]["kind"] = "consent"
    request["materials"][1]["value"] = True
    refresh(request, context)
    result = run(request, context)
    actual = row(result, "name")
    assert actual["status"] == "needs_user_action" and actual["value"] is None
    assert not result["mapping_complete"]


def test_inapplicable_required_field_skipped():
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"][1]["applies"]["value"] = False
    request["bindings"][1]["material_refs"] = []
    refresh(request, context)
    result = run(request, context)
    assert row(result, "name")["status"] == "not_applicable"
    assert result["mapping_complete"]


def test_partial_form_can_show_verified_fields_but_never_complete():
    request, context = mapping_case()
    request["form"]["snapshot"].update(completeness="partial", unread_reasons=["next-page"])
    refresh(request, context)
    result = run(request, context)
    assert row(result)["status"] == "mapped"
    assert not result["mapping_complete"] and "FORM_COVERAGE_INCOMPLETE" in result["issues"]


def test_unknown_field_and_missing_required_rule_block_mapping():
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"].append(field("unknown", "other"))
    context["form"]["verified_field_refs"].append("unknown")
    request["form"]["snapshot"]["fields"][1]["required"].update(state="unknown", value=None)
    refresh(request, context)
    result = run(request, context)
    assert not result["mapping_complete"]
    assert "FIELD_KIND_UNCONFIRMED" in row(result, "unknown")["issues"]
    assert "REQUIRED_UNCONFIRMED" in row(result, "name")["issues"]


@pytest.mark.parametrize("value", [None, [], {"form": None}, {"form": "secret"}])
def test_invalid_payload_is_redacted(value):
    _, context = mapping_case()
    result = run(value, context)
    assert result["status"] == "failed" and result["fields"] == []
    assert "secret" not in json.dumps(result)


def test_naive_clock_and_oversized_payload_rejected():
    request, context = mapping_case()
    assert map_fields(request, context, now=datetime(2026, 10, 23))["status"] == "failed"
    request["secret"] = "a" * 4_000_001
    assert run(request, context)["fields"] == []


def test_no_io_or_process_execution(monkeypatch):
    request, context = mapping_case()

    def forbidden(*args, **kwargs):
        raise AssertionError("매핑에서 I/O 또는 프로세스 호출")

    with monkeypatch.context() as patch:
        patch.setattr(builtins, "open", forbidden)
        patch.setattr(socket, "socket", forbidden)
        patch.setattr(subprocess, "Popen", forbidden)
        assert run(request, context)["mapping_complete"]


def test_no_essay_form_still_maps_profile_and_file():
    request, context = mapping_case()
    request["form"]["snapshot"]["fields"].pop(0)
    context["form"]["verified_field_refs"].remove("essay-1")
    request["bindings"].pop(0)
    context["verified_bindings"].pop(0)
    context["length_policies"] = []
    refresh(request, context)
    result = run(request, context)
    assert result["mapping_complete"]
    assert [r["field_ref"] for r in result["fields"]] == ["name", "resume"]


@pytest.mark.parametrize("access", ["requires_auth", "blocked", "unreadable"])
def test_inaccessible_form_never_exposes_values(access):
    request, context = mapping_case()
    request["form"]["snapshot"].update(access=access, completeness="partial", unread_reasons=[access])
    refresh(request, context)
    result = run(request, context)
    assert result["fields"] == [] and not result["mapping_complete"]


def test_below_minimum_and_raw_unicode_not_normalized():
    request, context = mapping_case()
    request["materials"][0]["value"] = "e\u0301\r\n"
    request["form"]["snapshot"]["fields"][0]["length"]["min_length"] = 5
    refresh(request, context)
    actual = row(run(request, context))
    assert actual["measured_length"] == 4 and actual["issues"] == ["LENGTH_OUT_OF_RANGE"]


def test_body_text_is_not_a_form():
    request, context = mapping_case()
    request["form"]["snapshot"]["scope"] = "posting"
    refresh(request, context)
    result = run(request, context)
    assert result["issues"] == ["POSTING_IS_NOT_FORM"] and result["fields"] == []
