"""실제 Chromium 검색 선택 회귀. 모델 점수나 외부 지원서 성공을 뜻하지 않는다."""

import hashlib
import unittest
from pathlib import Path

from modeling.form_agent.materials import Material, Materials
from modeling.form_agent.web_action_browser import execute, observe
from modeling.form_agent.web_action_combobox import select_combobox


class Matcher:
    def select(self, field, candidates):
        if field['kind'] != 'select':
            raise AssertionError('SELECT_FIELD_NOT_EXPOSED')
        return candidates[0]['material_ref']


class ComboboxBrowserTest(unittest.TestCase):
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

    def setUp(self):
        self.context = self.browser.new_context()
        self.page = self.context.new_page()
        self.site = 'http://127.0.0.1:49152'
        value = '가상대학교'
        self.store = Materials([Material('m1', 'profile', '학교', 'owner', 'application', '1',
                                        hashlib.sha256(value.encode()).hexdigest(), value=value, approved=True)], 'owner', 'application')

    def tearDown(self):
        self.context.close()

    def open(self, duplicate=False, linked=True):
        self.page.route('**/*', lambda route: route.fulfill(content_type='text/html; charset=utf-8', body='''
          <label>학교<input role="combobox" aria-controls="school-options"></label>
          <div role="listbox" id="unrelated"><button role="option">가상대학교</button></div>
          <div role="listbox" id="school-options" hidden></div>
          <script>const input=document.querySelector('input'),list=document.querySelector('#school-options');
          window.searchInputs=0;window.selectedCode=null;input.onclick=()=>{if(list.children.length)list.hidden=false;};
          input.oninput=()=>{window.searchInputs++;setTimeout(()=>{list.hidden=false;
            list.innerHTML='<button role="option">다른대학교</button><button role="option">가상대학교</button>';
            if(DUPLICATE)list.insertAdjacentHTML('beforeend','<button role="option">가상대학교</button>');
            for(const [index,button] of [...list.children].entries())button.onclick=()=>{
              input.value=button.textContent;window.selectedCode='campus-'+index;list.hidden=true;};
          },60);};</script>'''.replace('DUPLICATE', str(duplicate).lower())))
        self.page.goto(self.site+'/form')
        if not linked:
            self.page.locator('input').evaluate("e=>e.removeAttribute('aria-controls')")

    def act(self):
        snapshot = observe(self.page, '입력하고 임시저장', [], self.site)
        ref = next(e['ref'] for e in snapshot.data['elements'] if e.get('role') == 'combobox')
        try:
            return execute(self.page, snapshot, {'action': 'select', 'element_ref': ref}, self.store, Matcher(), self.site)
        finally:
            snapshot.close()

    def test_async_linked_exact_choice_and_same_text_still_requires_selection(self):
        self.open()
        receipt = self.act()
        self.assertEqual('campus-1', self.page.evaluate('window.selectedCode'))
        self.assertEqual({'label_verified': True, 'server_code_verified': False}, receipt['selection'])
        self.page.evaluate('window.selectedCode=null')
        repeated = self.act()
        self.assertFalse(repeated['already_matched'])
        self.assertEqual('campus-1', self.page.evaluate('window.selectedCode'))
        self.assertEqual(1, self.page.evaluate('window.searchInputs'))

    def test_duplicate_or_existing_value_never_clicks_or_overwrites(self):
        self.open(duplicate=True)
        with self.assertRaisesRegex(ValueError, 'OPTION_AMBIGUOUS'):
            self.act()
        self.assertIsNone(self.page.evaluate('window.selectedCode'))
        self.page.locator('input').fill('보존할 학교')
        with self.assertRaisesRegex(ValueError, 'EXISTING_VALUE'):
            self.act()
        self.assertEqual('보존할 학교', self.page.locator('input').input_value())

    def test_unlinked_listbox_is_not_used(self):
        self.open(linked=False)
        snapshot = observe(self.page, '학교 선택', [], self.site)
        ref = next(e['ref'] for e in snapshot.data['elements'] if e.get('role') == 'combobox')
        try:
            with self.assertRaisesRegex(ValueError, 'OPTION_REQUIRES_USER'):
                select_combobox(self.page, snapshot.handles[ref], snapshot.frames[ref], snapshot.metadata[ref],
                                '가상대학교', lambda: None, timeout_ms=350)
        finally:
            snapshot.close()
        self.assertIsNone(self.page.evaluate('window.selectedCode'))


if __name__ == '__main__':
    unittest.main()
