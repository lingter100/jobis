"""합성 자료로 대상 권한, 반복 행, 조건·단계의 잘못된 저장을 검증한다."""

import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest
from playwright.sync_api import sync_playwright

from modeling.form_agent.flow import FlowController, FlowPlan, Step, observe_flow
from modeling.form_agent.flow_evaluate import evaluate, verify_saved
from modeling.form_agent.flow_lab import content_frame, definitions, form_html, resources
from modeling.form_agent.lab import server_for
from modeling.form_agent.scope import metadata_hash


@pytest.fixture(scope='module')
def browser():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        yield browser
        browser.close()


@pytest.fixture
def flow(browser, tmp_path):
    case = definitions()[1]
    server = server_for([case], tmp_path, renderer=form_html)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f'http://127.0.0.1:{server.server_port}'
    url = site + '/form/' + case['id']
    store, state, plan, expected, files = resources(tmp_path, case, url)
    context = browser.new_context()
    context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(site + '/') else r.abort())
    page = context.new_page()
    page.goto(url)
    frame = content_frame(page, case)
    controller = FlowController(plan, store, {site})
    yield page, frame, controller, state, expected, files
    controller.close()
    context.close()
    server.shutdown()
    server.server_close()


def to_history(page, controller):
    for _ in range(20):
        row = controller.advance(page)
        if row['receipt']['action'] == 'next':
            return
    pytest.fail('첫 단계가 끝나지 않음')


def test_false_checkboxes_are_checked_once_per_step_and_row(flow):
    page, frame, controller, _, expected, files = flow
    receipts = []
    for _ in range(50):
        record = controller.advance(page)
        receipts.append(record['receipt'])
        if record['receipt']['action'] == 'save_draft':
            break
    assert len([r for r in receipts if r.get('label') == '추가 항목 보유']) == 3
    assert len([r for r in receipts if r.get('label') == '재직 중']) == 2
    assert len([r for r in receipts if r['action'] == 'add_row']) == 1
    frame.get_by_text('임시저장 완료', exact=True).wait_for()
    assert verify_saved(frame, expected, files)[0] == []
    assert frame.evaluate('window.submitCalls') == 0


def test_existing_value_is_not_hidden_by_conditional_toggle(flow):
    page, frame, controller, _, _, _ = flow
    frame.locator('[data-k=qualified]').check()
    frame.locator('[data-k=certificate_number]').fill('사용자 입력')
    with pytest.raises(ValueError, match='EXISTING_VALUE_REQUIRES_REVIEW'):
        controller.advance(page)
    assert frame.locator('[data-k=certificate_number]').input_value() == '사용자 입력'


def test_completed_field_edit_stops_before_save(flow):
    page, frame, controller, _, _, _ = flow
    controller.advance(page)
    frame.locator('[data-k=name]').fill('직접 수정')
    with pytest.raises(ValueError, match='COMPLETED_VALUE_CHANGED'):
        controller.advance(page)


def test_reordered_rows_do_not_swap_histories(flow):
    page, frame, controller, _, _, _ = flow
    to_history(page, controller)
    for _ in range(15):
        record = controller.advance(page)
        if record['receipt']['action'] == 'add_row':
            break
    frame.evaluate("document.querySelector('#rows').prepend(document.querySelector('#rows').lastElementChild)")
    with pytest.raises(ValueError, match='COMPLETED_CONTEXT_CHANGED'):
        controller.advance(page)


def test_revoked_completed_material_prevents_step_change(flow):
    page, _, controller, state, _, _ = flow
    first = controller.advance(page)
    ref = first['receipt']['material_ref']
    state['authority'] = replace(state['authority'], grants=tuple(g for g in state['authority'].grants
                                                                if g.material_ref != ref))
    with pytest.raises(ValueError, match='MATERIAL_NOT_AUTHORIZED'):
        controller.advance(page)


def test_lying_matcher_cannot_select_outside_target(flow):
    page, frame, controller, _, _, _ = flow
    target = controller.materials.target
    foreign = next(g.material_ref for g in controller.materials.authority().grants if g.target != target)

    class Matcher:
        def select(self, field, candidates):
            assert foreign not in {m['material_ref'] for m in candidates}
            return foreign

    controller.matcher = Matcher()
    frame.locator('[data-k=name]').evaluate("e=>e.setAttribute('aria-label','새 성명 표현')")
    with pytest.raises(ValueError, match='SELECTION_OUTSIDE_SCOPE'):
        controller.advance(page)


@pytest.mark.parametrize('fault,error', [('next_noop', 'STEP_DID_NOT_ADVANCE'), ('add_noop', 'ROW_DID_NOT_ADVANCE')])
def test_nonprogress_is_bounded(flow, fault, error):
    page, frame, controller, _, _, _ = flow
    if fault == 'next_noop':
        frame.locator('[data-next]').first.evaluate('e=>e.onclick=()=>{}')
    else:
        frame.locator('#add').evaluate('e=>e.onclick=()=>{}')
    with pytest.raises(ValueError, match=error):
        for _ in range(40):
            controller.advance(page)
    assert not frame.evaluate('window.savedState')


def test_unknown_conditional_field_never_reaches_save(flow):
    page, frame, controller, _, _, _ = flow
    frame.locator('[data-step="0"]').evaluate("e=>e.insertAdjacentHTML('afterbegin','<label>미확인 조건<input required></label>')")
    with pytest.raises(ValueError, match='MATERIAL_MISSING'):
        controller.advance(page)


def test_consent_is_not_a_profile_checkbox(flow):
    page, frame, controller, state, _, _ = flow
    frame.locator('[data-k=qualified]').evaluate("e=>e.setAttribute('aria-label','개인정보 동의')")
    store = controller.materials
    grant = next(g for g in state['authority'].grants if g.target == store.target
                 and store.values[g.material_ref].label == '자격 보유')
    store.values[grant.material_ref] = replace(store.values[grant.material_ref], label='개인정보 동의')
    state['authority'] = replace(state['authority'], grants=tuple(
        replace(g, metadata_sha256=metadata_hash(store.values[g.material_ref])) if g == grant else g
        for g in state['authority'].grants))
    with pytest.raises(ValueError, match='CONSENT_REQUIRES_USER'):
        for _ in range(10):
            controller.advance(page)


def test_missing_stage_plan_does_not_treat_early_save_as_complete(flow):
    page, _, controller, _, _, _ = flow
    controller.plan = FlowPlan(controller.plan.url, controller.materials.target, (Step('기본 정보'),), tuple(
        f for f in controller.plan.required_fields if f.slot.step == '기본 정보'))
    with pytest.raises(ValueError, match='UNPLANNED_NEXT_STEP'):
        for _ in range(15):
            controller.advance(page)


def test_expected_conditional_fields_must_appear_before_next(flow):
    page, frame, controller, _, _, _ = flow
    frame.locator('[data-k=qualified]').evaluate('e=>e.onchange=()=>{}')
    with pytest.raises(ValueError, match='REQUIRED_FIELD_NOT_OBSERVED'):
        for _ in range(10):
            controller.advance(page)
    assert frame.locator('[data-step="0"]').is_visible()


def test_completed_metadata_change_stops_save(flow):
    page, frame, controller, _, _, _ = flow
    controller.advance(page)
    frame.locator('[data-k=name]').evaluate('e=>e.maxLength=1')
    with pytest.raises(ValueError, match='COMPLETED_METADATA_CHANGED'):
        controller.advance(page)


def test_plan_for_other_position_cannot_be_used(flow):
    _, _, controller, _, _, _ = flow
    changed = replace(controller.plan, target=replace(controller.materials.target, position='다른 직무'))
    with pytest.raises(ValueError, match='PLAN_TARGET_MISMATCH'):
        FlowController(changed, controller.materials, controller.allowed)


def test_identical_context_in_two_frames_is_ambiguous(browser):
    page = browser.new_page()
    try:
        page.set_content('<section role="region" aria-label="기본"><label>성명<input></label></section>'
                         '<iframe srcdoc=\'<section role="region" aria-label="기본"><label>성명<input></label></section>\'></iframe>')
        page.locator('iframe').element_handle().content_frame().locator('input').wait_for()
        snapshot = observe_flow(page, {'about://'})
        try:
            assert 'DUPLICATE_CONTROL_CONTEXT' in snapshot.data['unread_reasons']
        finally:
            snapshot.close()
    finally:
        page.close()


def test_save_message_without_server_write_fails_fresh_readback(tmp_path):
    case = {**definitions()[1], 'fault': 'save_noop'}
    # module browser fixture의 Sync loop와 독립 평가기의 loop를 격리한다.
    with ThreadPoolExecutor(max_workers=1) as pool:
        summary = pool.submit(evaluate, tmp_path / 'save-failure', cases=[case]).result()
    assert summary['saved'] == 0
    assert summary['correct_fields'] == 0
    assert summary['submit_calls'] == 0
