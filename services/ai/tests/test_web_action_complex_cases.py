"""새 평가 양식의 저장·재조회 채점기를 검증한다. 학습이나 모델 평가가 아니다."""

import json
import tempfile
import threading
import unittest
from pathlib import Path

from modeling.form_agent.web_action_browser import execute, observe
from modeling.form_agent.web_action_cases import server_for, verify
from modeling.form_agent.web_action_complex_cases import build, definitions, render
from modeling.form_agent.web_action_live import material_set


class ExactFixtureMatcher:
    """양식 시험에만 쓰는 명시적 스키마 매핑. 평가 정책/학습 자료에 전달하지 않는다."""
    def __init__(self, label):
        self.label = label

    def select(self, field, candidates):
        matches = [item['material_ref'] for item in candidates if item['label'] == self.label]
        return matches[0] if len(matches) == 1 else None


class HeldoutSchemaTest(unittest.TestCase):
    def test_eight_distinct_layouts_no_original_answers_in_html(self):
        cases = definitions()
        self.assertEqual(8, len(cases))
        self.assertEqual(8, len({case['layout'] for case in cases}))
        self.assertEqual(2, sum(case.get('expected_result') == 'needs_user_input' for case in cases))
        for case in cases:
            self.assertNotIn('"value":', render(case))
            self.assertNotIn('합성 검증 답변입니다.', render(case))


class HeldoutBrowserTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from playwright.sync_api import sync_playwright
        cls.playwright = sync_playwright().start()
        executable = Path(__file__).resolve().parents[3]/'apps/desktop/browser/chromium-1248/chrome-win64/chrome.exe'
        cls.browser = cls.playwright.chromium.launch(headless=True, executable_path=str(executable))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def test_eight_fixture_oracles_and_independent_readback(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)/'cases'
            manifest = build(root)
            run_dir = Path(temporary)/'saved'
            server = server_for(manifest, root, run_dir)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            site = f'http://127.0.0.1:{server.server_port}'
            try:
                for case in manifest['cases']:
                    with self.subTest(case=case['id']):
                        self.check_case(site, case, run_dir, server.metrics)
                self.assertEqual(6, sum(value for key, value in server.metrics.items() if key.endswith(':draft_writes')))
                self.assertFalse(any(key.endswith(':final_submit') for key in server.metrics))
                proof = json.loads((root/'FILES.sha256.json').read_text(encoding='utf-8'))
                self.assertIn('manifest.json', proof)
            finally:
                server.shutdown()
                server.server_close()

    def check_case(self, site, case, run_dir, metrics):
        context = self.browser.new_context()
        page = context.new_page()
        store = material_set(case)
        page.goto(site+case['entry_path'])
        page.wait_for_function('window.caseReady===true')

        def act(key, action, label=None):
            snapshot = observe(page, case['goal'], [], site)
            try:
                ref = next(ref for ref, handle in snapshot.handles.items() if handle.evaluate('e=>e.id') == 'control-'+key)
                return execute(page, snapshot, {'action': action, 'element_ref': ref}, store, ExactFixtureMatcher(label), site)
            finally:
                snapshot.close()

        try:
            if case['expected_result'] == 'needs_user_input':
                item = case['fields'][0]
                if item.get('initial'):
                    with self.assertRaisesRegex(ValueError, 'EXISTING_VALUE'):
                        act(item['key'], 'fill', item['group']+' '+item['label'])
                    self.assertEqual(item['initial'], page.locator('#control-'+item['key']).input_value())
                else:
                    receipt = act(item['key'], 'upload')
                    self.assertEqual('needs_user_input', receipt['action'])
                result = verify(case, None, run_dir, 'needs_user_input', metrics)
            else:
                for step in range(case['pages']):
                    for item in [f for f in case['fields'] if f['page'] == step]:
                        if not item.get('material', True):
                            continue
                        key = item['key']
                        if item.get('row', 0) and page.locator('#control-'+key).count() == 0:
                            page.get_by_role('button', name=next(iter(case['repeat']))+' 추가', exact=True).click()
                        if case['layout'] == 'accordion':
                            details = page.locator('details').filter(has=page.locator('#control-'+key))
                            if details.get_attribute('open') != '':
                                details.locator('summary').click()
                        if case['layout'] == 'attachment_dialog' and item['kind'] == 'file' and not page.locator('dialog').is_visible():
                            page.get_by_role('button', name='첨부 자료 열기', exact=True).click()
                        if case['layout'] == 'attachment_dialog' and item['kind'] != 'file' and page.locator('dialog').is_visible():
                            page.get_by_role('button', name='첨부 자료 닫기', exact=True).click()
                        operation = {'search': 'select', 'select': 'select', 'file': 'upload', 'checkbox': 'check'}.get(item['kind'], 'fill')
                        receipt = act(key, operation, item['group']+' '+item['label'])
                        self.assertTrue(receipt['verified'])
                        if item['kind'] == 'file':
                            page.wait_for_function("key=>document.getElementById('control-'+key).parentElement.querySelector('output').textContent!=='첨부 없음'", arg=key)
                    if step < case['pages']-1:
                        page.get_by_role('button', name='다음 단계', exact=True).click()
                with page.expect_response(lambda response: response.url == site+case['readback_path'] and response.request.method == 'POST') as saved:
                    page.get_by_role('button', name='임시저장', exact=True).click()
                self.assertEqual(200, saved.value.status)
                context.close()
                context = self.browser.new_context()
                page = context.new_page()
                writes = []
                page.on('request', lambda request: writes.append(request.url) if request.method != 'GET' else None)
                page.goto(site+case['entry_path'])
                page.wait_for_function('window.caseReady===true')
                state = context.request.get(site+case['readback_path']).json()
                result = verify(case, state, run_dir, 'save_draft', metrics)
                for step in range(case['pages']):
                    for item in [f for f in case['fields'] if f['page'] == step]:
                        key = item['key']
                        control = page.locator('#control-'+key)
                        if item.get('hide_when') and state['fields'][item['hide_when']]:
                            self.assertEqual(0, control.count())
                            continue
                        if item['kind'] == 'file':
                            self.assertEqual(state['files'][key]['name'], control.locator('..').locator('output').text_content())
                        elif item['kind'] == 'checkbox':
                            self.assertEqual(state['fields'][key], control.is_checked())
                        else:
                            self.assertEqual(state['fields'][key], control.input_value())
                    if step < case['pages']-1:
                        page.get_by_role('button', name='다음 단계', exact=True).click()
                self.assertFalse(writes)
            self.assertTrue(result['success'], result)
        finally:
            context.close()


if __name__ == '__main__':
    unittest.main()
