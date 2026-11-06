import hashlib
from dataclasses import replace

import pytest
from playwright.sync_api import sync_playwright

from modeling.form_agent.dom import observe, questions
from modeling.form_agent.executor import execute
from modeling.form_agent.materials import Material, Materials
from modeling.form_agent.policy import HybridPolicy, ReferencePolicy, RulePolicy, action_schema, proposal


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        yield browser
        browser.close()


@pytest.fixture
def page(browser):
    page = browser.new_page()
    yield page
    page.close()


def material(value="원문\n두 번째 줄 😀", kind="answer", **kwargs):
    return Material("answer-1", kind, "문항", "owner", "app", "r1",
                    hashlib.sha256(str(value).encode()).hexdigest(), value=value, approved=True, **kwargs)


def store(m=None):
    return Materials([m or material()], "owner", "app")


def setup(page, html='<label>문항<textarea maxlength="200" required></textarea></label>'):
    page.set_content(html)
    return observe(page, {"about://"})


def fill(page, snapshot, materials=None):
    return execute(page, snapshot, proposal(snapshot, "fill", snapshot.data["elements"][0]["ref"], "answer-1"),
                   materials or store(), {"about://"})


def test_exact_text_and_snapshot_replay_rejection(page):
    snapshot = setup(page)
    assert fill(page, snapshot)["verified"]
    assert page.locator("textarea").input_value() == material().value
    with pytest.raises(ValueError, match="STALE_OBSERVATION"):
        fill(page, snapshot)
    snapshot.close()


@pytest.mark.parametrize("script,error", [
    ("document.querySelector('textarea').maxLength=1", "FIELD_METADATA_CHANGED"),
    ("document.querySelector('textarea').value='user edit'", "FIELD_VALUE_CHANGED"),
    ("document.querySelector('textarea').outerHTML='<textarea></textarea>'", "ELEMENT_CHANGED")])
def test_changes_between_observation_and_execution_are_blocked(page, script, error):
    snapshot = setup(page)
    page.evaluate(script)
    with pytest.raises(ValueError, match=error):
        fill(page, snapshot)
    snapshot.close()


def test_length_does_not_truncate_original(page):
    snapshot = setup(page, '<label>문항<textarea maxlength="4"></textarea></label>')
    with pytest.raises(ValueError, match="LENGTH_EXCEEDED"):
        fill(page, snapshot)
    assert page.locator("textarea").input_value() == ""
    snapshot.close()


def test_editor_preserves_line_breaks(page):
    snapshot = setup(page, '<label id="q">문항</label><div contenteditable="true" aria-labelledby="q"></div>')
    assert fill(page, snapshot)["verified"]
    assert page.locator('[contenteditable]').inner_text() == material().value
    snapshot.close()


def test_unseen_frame_and_shadow_fields_are_observed(page):
    page.set_content('<div id="host"></div><iframe srcdoc="<label>프레임 문항<textarea required></textarea></label>"></iframe>')
    page.locator("iframe").wait_for()
    page.evaluate("document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<label>문항<textarea></textarea></label>'")
    snapshot = observe(page, {"about://"})
    assert {q["text"] for q in questions(snapshot)} == {"문항", "프레임 문항"}
    snapshot.close()


def test_final_submit_and_implicit_submit_buttons_are_blocked(page):
    snapshot = setup(page, '<form><button>임시저장</button><button type="button">최종 제출</button></form>')
    for row in snapshot.data["elements"]:
        with pytest.raises(ValueError, match="BUTTON_EFFECT_UNVERIFIED"):
            execute(page, snapshot, proposal(snapshot, "save_draft", row["ref"]), store(), {"about://"})
    snapshot.close()


def test_consent_is_not_automatically_checked(page):
    snapshot = setup(page, '<label><input type="checkbox">개인정보 동의</label>')
    action = proposal(snapshot, "check", snapshot.data["elements"][0]["ref"], "answer-1")
    with pytest.raises(ValueError, match="CONSENT_REQUIRES_USER"):
        execute(page, snapshot, action, store(material(True, "profile")), {"about://"})
    assert not page.locator("input").is_checked()
    snapshot.close()


@pytest.mark.parametrize("change", [{"owner": "other"}, {"application": "other"}, {"approved": False},
                                   {"value": "modified"}, {"revision": ""}])
def test_material_permissions_and_hash_are_verified(change):
    with pytest.raises(ValueError):
        store(replace(material(), **change))


def test_material_approval_is_not_implicit():
    m = Material("new", "answer", "문항", "owner", "app", "r1", hashlib.sha256(b"x").hexdigest(), value="x")
    with pytest.raises(ValueError, match="MATERIAL_NOT_AUTHORIZED"):
        store(m)


def test_upload_checks_original_bytes_and_type(page, tmp_path):
    path = tmp_path / "test.pdf"
    path.write_bytes(b"synthetic file")
    m = Material("file-1", "file", "문항", "owner", "app", "r1", hashlib.sha256(path.read_bytes()).hexdigest(),
                 path=path, media_type="application/pdf", approved=True)
    materials = Materials([m], "owner", "app")
    snapshot = setup(page, '<label>문항<input type="file" accept="image/jpeg"></label>')
    action = proposal(snapshot, "upload", snapshot.data["elements"][0]["ref"], "file-1")
    with pytest.raises(ValueError, match="FILE_TYPE_NOT_ALLOWED"):
        execute(page, snapshot, action, materials, {"about://"})
    path.write_bytes(b"tampered")
    with pytest.raises(ValueError, match="MATERIAL_CHANGED"):
        execute(page, snapshot, action, materials, {"about://"})
    snapshot.close()


def test_unknown_and_ambiguous_answers_require_user(page):
    snapshot = setup(page)
    policy = RulePolicy()
    assert policy.choose(snapshot, [], [])["action"] == "needs_user_input"
    candidate = material().catalog()
    assert policy.choose(snapshot, [candidate, {**candidate, "material_ref": "other"}], [])["action"] == "needs_user_input"
    snapshot.close()


def test_no_source_values_are_in_model_catalog():
    catalog = store().catalog()
    assert material().value not in str(catalog)
    assert "path" not in catalog[0] and "sha256" not in catalog[0]


def test_reference_policy_skips_verified_false_checkbox_before_semantic_question(page):
    class Matcher:
        def __init__(self):
            self.calls = []

        def select(self, field, candidates):
            assert field["label"] == "새 문항"
            assert [c["material_ref"] for c in candidates] == ["answer-1"]
            return "answer-1"

    snapshot = setup(page, '<label><input type="checkbox">해외 면접 필요</label><label>새 문항<textarea></textarea></label>')
    action = ReferencePolicy(Matcher()).choose(snapshot, store().catalog(), [
        {"action": "check", "label": "해외 면접 필요", "verified": True}])
    assert action["action"] == "fill"
    assert action["field_ref"] == snapshot.data["elements"][1]["ref"]
    snapshot.close()


def test_schema_restricts_tool_kind_without_label_answer_oracle(page):
    snapshot = setup(page, '<label>다른 라벨<select><option></option><option>대전</option></select></label>')
    schema = action_schema(snapshot, store(material("대전", "profile")).catalog())
    choice = schema["anyOf"][0]["properties"]
    assert choice["action"]["enum"] == ["select"]
    assert choice["material_ref"]["enum"] == ["answer-1"]
    assert all(set(branch["required"]) == {"snapshot_id", "action", "field_ref", "material_ref", "reason"}
               for branch in schema["anyOf"])
    snapshot.close()


def test_schema_prevents_repeated_fill_and_early_save(page):
    snapshot = setup(page, '<label>문항<textarea>기존 답변</textarea></label><label>이름<input></label>'
                          '<button type="button">임시저장</button>')
    schema = action_schema(snapshot, store().catalog())
    branches = schema["anyOf"]
    assert all(b["properties"]["action"]["enum"] == ["needs_user_input"] for b in branches)
    snapshot.close()


def test_unchecked_required_checkbox_is_not_a_completed_input(page):
    snapshot = setup(page, '<label><input type="checkbox" required>해외 면접 필요</label>'
                          '<button type="button">임시저장</button>')
    assert snapshot.data["elements"][0]["has_value"] is False
    schema = action_schema(snapshot, store(material(True, "profile")).catalog())
    assert all("save_draft" not in b["properties"]["action"]["enum"] for b in schema["anyOf"])
    snapshot.close()


def test_synthetic_material_ids_are_opaque_case_specific_and_sorted(tmp_path):
    import re

    from modeling.form_agent.lab import definitions, resources

    cases = definitions()
    (tmp_path / "first").mkdir()
    (tmp_path / "second").mkdir()
    first = resources(tmp_path / "first", cases[0])[0].catalog()
    second = resources(tmp_path / "second", cases[1])[0].catalog()
    refs = [m["material_ref"] for m in first]
    assert all(re.fullmatch(r"m-[0-9a-f]{16}", r) for r in refs)
    assert refs == sorted(refs)
    assert not set(refs) & {m["material_ref"] for m in second}


def test_hybrid_keeps_exact_ambiguous_and_save_actions_out_of_model(page):
    class NeverCalled:
        def __init__(self):
            self.calls = []

        def choose(self, *_):
            raise AssertionError("확정 대응과 저장 진행은 모델 호출 대상이 아님")

    policy = HybridPolicy(NeverCalled())
    snapshot = setup(page)
    catalog = store().catalog()
    assert policy.choose(snapshot, catalog, [])["action"] == "fill"
    assert policy.choose(snapshot, catalog * 2, [])["reason"] == "EXACT_CANDIDATES_AMBIGUOUS"
    snapshot.close()
    snapshot = setup(page, '<button type="button">임시저장</button>')
    assert policy.choose(snapshot, catalog, [])["action"] == "save_draft"
    snapshot.close()


def test_hybrid_only_sends_unresolved_field_to_matcher(page):
    class Matcher:
        def __init__(self):
            self.calls = []

        def choose(self, scoped, catalog, history):
            assert len(scoped.data["elements"]) == 1
            assert scoped.data["elements"][0]["label"] == "새로운 문구"
            assert history == []
            return proposal(scoped, "needs_user_input", reason="NO_MATCH")

    snapshot = setup(page, '<label>새로운 문구<textarea></textarea></label><button type="button">임시저장</button>')
    assert HybridPolicy(Matcher()).choose(snapshot, store().catalog(), [])["reason"] == "NO_MATCH"
    snapshot.close()


def test_unlabeled_control_prevents_rule_save(page):
    snapshot = setup(page, '<input><button type="button">임시저장</button>')
    assert RulePolicy().choose(snapshot, [], [])["reason"] == "OBSERVATION_INCOMPLETE"
    snapshot.close()


def test_duplicate_field_context_requires_explicit_row_binding(page):
    snapshot = setup(page, '<label>문항<textarea></textarea></label><label>문항<textarea></textarea></label>')
    assert "DUPLICATE_CONTROL_CONTEXT" in snapshot.data["unread_reasons"]
    with pytest.raises(ValueError, match="OBSERVATION_INCOMPLETE"):
        fill(page, snapshot)
    snapshot.close()


def test_new_blank_step_is_not_skipped_due_to_old_label_history(page):
    snapshot = setup(page)
    action = RulePolicy().choose(snapshot, store().catalog(), [{"action": "fill", "label": "문항", "verified": True}])
    assert action["action"] == "fill"
    snapshot.close()
