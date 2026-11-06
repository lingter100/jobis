"""새 동적 DOM만 사용한다. 고정 모델 평가와 실제 사이트 입력은 실행하지 않는다."""

import hashlib

import pytest
from playwright.sync_api import sync_playwright

from modeling.form_agent.dom import observe
from modeling.form_agent.executor import execute
from modeling.form_agent.flow import observe_flow
from modeling.form_agent.materials import Material, Materials
from modeling.form_agent.policy import proposal


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as pw:
        value = pw.chromium.launch(headless=True)
        yield value
        value.close()


def setup(browser, *, expected=True, mode="replace"):
    page = browser.new_page()
    page.set_content("""<label>추가 경력 보유<input id="qualified" name="qualified" type="checkbox"></label>
      <iframe srcdoc="<body></body>"></iframe>
      <script>window.clicks=0;document.addEventListener('click',e=>{
        if(e.target.matches('input[type=checkbox]'))window.clicks++;
      });</script>""")
    page.locator("iframe").content_frame.locator("body").wait_for(state="attached")
    page.locator("input").evaluate("(e,checked)=>e.checked=checked", expected if mode == "already" else not expected)
    page.locator("input").evaluate("""(e,mode)=>e.addEventListener('change',()=>{
      const replacement=e.cloneNode(true);replacement.checked=e.checked;
      if(mode==='value-mismatch')replacement.checked=!e.checked;
      if(mode==='metadata')replacement.name='different-field';
      if(mode==='label')replacement.setAttribute('aria-label','다른 조건');
      if(mode==='other-frame'){
        const label=document.createElement('label');label.textContent='추가 경력 보유';
        label.append(replacement);document.querySelector('iframe').contentDocument.body.append(label);e.remove();return;
      }
      e.replaceWith(replacement);
      if(mode==='ambiguous'){
        const label=replacement.closest('label'),duplicate=label.cloneNode(true);
        duplicate.querySelector('input').checked=replacement.checked;label.after(duplicate);
      }
      if(mode==='page-change')location.hash='other-step';
    })""", mode)
    snapshot = observe(page, {"about://"})
    material = Material("profile:qualified", "profile", "추가 경력 보유", "owner", "application", "1",
                        hashlib.sha256(str(expected).encode()).hexdigest(), value=expected, approved=True)
    materials = Materials([material], "owner", "application")
    action = proposal(snapshot, "check", snapshot.data["elements"][0]["ref"], material.ref)
    return page, snapshot, action, materials


@pytest.mark.parametrize("expected", [True, False])
def test_replaced_control_is_read_without_clicking_again(browser, expected):
    page, snapshot, action, materials = setup(browser, expected=expected)
    try:
        receipt = execute(page, snapshot, action, materials, {"about://"})
        assert receipt["verified"] is True
        assert page.locator("input").is_checked() is expected
        assert page.evaluate("window.clicks") == 1
        with pytest.raises(ValueError, match="STALE_OBSERVATION"):
            execute(page, snapshot, action, materials, {"about://"})
        assert page.evaluate("window.clicks") == 1
    finally:
        snapshot.close()
        page.close()


@pytest.mark.parametrize("mode,error", [
    ("ambiguous", "CHECK_TARGET_AMBIGUOUS"),
    ("metadata", "FIELD_METADATA_CHANGED"),
    ("label", "FIELD_METADATA_CHANGED"),
    ("value-mismatch", "CHECK_MISMATCH"),
    ("other-frame", "FIELD_METADATA_CHANGED"),
    ("page-change", "PAGE_CHANGED"),
])
def test_replaced_control_does_not_guess_a_target(browser, mode, error):
    page, snapshot, action, materials = setup(browser, mode=mode)
    try:
        with pytest.raises(ValueError, match=error):
            execute(page, snapshot, action, materials, {"about://"})
        assert page.evaluate("window.clicks") == 1
        assert snapshot.used is True
    finally:
        snapshot.close()
        page.close()


def test_already_matching_checkbox_does_not_receive_a_click(browser):
    page, snapshot, action, materials = setup(browser, mode="already")
    try:
        assert execute(page, snapshot, action, materials, {"about://"})["verified"]
        assert page.evaluate("window.clicks") == 0
    finally:
        snapshot.close()
        page.close()


@pytest.mark.parametrize("group", ["fieldset", "aria"])
@pytest.mark.parametrize("change,error", [
    ("input", None),
    ("duplicate", "CHECK_TARGET_AMBIGUOUS"),
    ("group", "FIELD_METADATA_CHANGED"),
    ("reorder", "FIELD_METADATA_CHANGED"),
])
def test_repeated_checkbox_readback_keeps_original_group(browser, group, change, error):
    page = browser.new_page()
    start, end = ("<fieldset><legend>경력</legend>", "</fieldset>") if group == "fieldset" else (
        '<div role="group" aria-label="경력">', "</div>")
    page.set_content('<section role="region" aria-label="이력">' +
                     (start + '<label>재직 중<input type="checkbox"></label>' + end) * 2 +
                     '</section><script>window.clicks=0;document.addEventListener("click",e=>{'
                     'if(e.target.matches("input"))window.clicks++;});</script>')
    page.locator("input").nth(1).evaluate("""(e,change)=>e.addEventListener('change',()=>{
      const group=e.closest('fieldset,[role=group]'),replacement=e.cloneNode(true);
      replacement.checked=e.checked;
      if(change==='group'){group.replaceWith(group.cloneNode(true));return;}
      e.replaceWith(replacement);
      if(change==='duplicate')replacement.closest('label').after(replacement.closest('label').cloneNode(true));
      if(change==='reorder')group.parentElement.prepend(group);
    })""", change)
    snapshot = observe_flow(page, {"about://"})
    material = Material("profile:current", "profile", "재직 중", "owner", "application", "1",
                        hashlib.sha256(str(True).encode()).hexdigest(), value=True, approved=True)
    materials = Materials([material], "owner", "application")
    action = proposal(snapshot, "check", snapshot.data["elements"][1]["ref"], material.ref)
    try:
        assert snapshot.data["unread_reasons"] == []
        if error:
            with pytest.raises(ValueError, match=error):
                execute(page, snapshot, action, materials, {"about://"})
        else:
            assert execute(page, snapshot, action, materials, {"about://"})["verified"]
            assert page.locator("input").nth(0).is_checked() is False
            assert page.locator("input").nth(1).is_checked() is True
        assert page.evaluate("window.clicks") == 1
        assert snapshot.used is True
    finally:
        snapshot.close()
        page.close()
