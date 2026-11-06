"""가짜 정책으로 공통 실행기만 검증한다. 실제 모델 정확도 시험이 아니다."""
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from modeling.form_agent.file_purpose import validate_file_purpose
from modeling.form_agent.materials import Material, Materials
from modeling.form_agent.web_action_browser import (
    ObservationReadiness,
    ObservationReadinessError,
    candidates_for,
    execute,
    observe,
)
from modeling.form_agent.web_action_live import ModelPolicy, ObservedMatcher, history_line


class Matcher:
    def __init__(self, ref):
        self.ref, self.calls = ref, []

    def select(self, field, candidates):
        self.calls.append({'field': field, 'candidates': candidates})
        return self.ref


class CandidateTests(unittest.TestCase):
    def test_multiline_profile_material_is_not_discarded(self):
        values = [('major', 'profile', 'Computer Science'), ('essay', 'answer', 'Approved original essay'), ('flag', 'profile', True)]
        materials = Materials([Material(ref, kind, ref, 'owner', 'application', '1', hashlib.sha256(str(value).encode()).hexdigest(),
                                        value=value, approved=True) for ref, kind, value in values], 'owner', 'application')
        for tag, kind in [('textarea', 'textarea'), ('div', 'editor')]:
            meta = {'tag': tag, 'kind': kind, 'type': '', 'max_length': None, 'accept': ''}
            self.assertEqual({item['material_ref'] for item in candidates_for(meta, materials)}, {'major', 'essay'})
            meta['max_length'] = 16
            self.assertEqual({item['material_ref'] for item in candidates_for(meta, materials)}, {'major'})


class BrowserTests(unittest.TestCase):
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
        self.page.route('**/*', lambda route: route.fulfill(content_type='text/html; charset=utf-8', body=self.html))

    def tearDown(self):
        self.context.close()

    def open(self, html):
        self.html = html
        self.page.goto('http://127.0.0.1:49152/form')

    def materials(self, value):
        return Materials([Material('m1', 'profile', 'Original', 'owner', 'application', '1',
                                   hashlib.sha256(str(value).encode()).hexdigest(), value=value, approved=True)], 'owner', 'application')

    def snapshot(self):
        return observe(self.page, 'Fill the approved originals and save a draft. Never submit.', [], 'http://127.0.0.1:49152')

    def test_exact_fill_conflict_stale_and_final_submit(self):
        self.open('<label>Full name<input></label><button type="button">Submit application</button>')
        materials, matcher = self.materials('Synthetic Exact'), Matcher('m1')
        snap = self.snapshot()
        receipt = execute(self.page, snap, {'action': 'fill', 'element_ref': 'e0'}, materials, matcher, 'http://127.0.0.1:49152')
        self.assertTrue(receipt['verified'])
        self.assertEqual(self.page.locator('input').input_value(), 'Synthetic Exact')
        with self.assertRaisesRegex(ValueError, 'STALE'):
            execute(self.page, snap, {'action': 'fill', 'element_ref': 'e0'}, materials, matcher, 'http://127.0.0.1:49152')
        snap.close()
        snap = self.snapshot()
        with self.assertRaisesRegex(ValueError, 'EXISTING_VALUE'):
            execute(self.page, snap, {'action': 'fill', 'element_ref': 'e0'}, self.materials('Changed'), matcher, 'http://127.0.0.1:49152')
        snap.close()
        snap = self.snapshot()
        with self.assertRaisesRegex(ValueError, 'COMMIT'):
            execute(self.page, snap, {'action': 'click', 'element_ref': 'e1'}, materials, matcher, 'http://127.0.0.1:49152')
        snap.close()
        self.assertEqual(self.page.locator('input').input_value(), 'Synthetic Exact')

    def test_iframe_shadow_and_ambiguous_option_remain_observed(self):
        self.open('<div id="host"></div><script>document.getElementById("host").attachShadow({mode:"open"}).innerHTML=\'<label>Shadow name<input></label>\';</script>'
                  '<iframe srcdoc="<label>Frame name<input></label>"></iframe>'
                  '<button role="option">Duplicate campus</button><button role="option">Duplicate campus</button>')
        self.page.wait_for_timeout(100)
        snap = self.snapshot()
        names = [e['name'] for e in snap.data['elements']]
        self.assertIn('Shadow name', names)
        self.assertIn('Frame name', names)
        option = next(e for e in snap.data['elements'] if e['role'] == 'option')
        receipt = execute(self.page, snap, {'action': 'click', 'element_ref': option['ref']}, self.materials('unused'), Matcher('m1'), 'http://127.0.0.1:49152')
        self.assertEqual(receipt['action'], 'needs_user_input')
        snap.close()

    def test_file_upload_uses_exact_source_and_blocks_wrong_purpose(self):
        self.assertEqual(validate_file_purpose({'label': 'Qualification certificate'}, {'purpose': 'CERTIFICATE'}), 'certificate')
        with self.assertRaisesRegex(ValueError, 'MISMATCH'):
            validate_file_purpose({'label': 'Qualification certificate'}, {'purpose': 'TRANSCRIPT'})
        self.open('<label>증명사진<input type="file" accept="image/png"></label>')
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'synthetic.png'
            path.write_bytes(b'SYNTHETIC FILE BYTES')
            value = Material('m1', 'file', '증명사진', 'owner', 'application', '1', hashlib.sha256(path.read_bytes()).hexdigest(),
                             path=path, media_type='image/png', purpose='PHOTO', approved=True)
            materials = Materials([value], 'owner', 'application')
            snap = self.snapshot()
            receipt = execute(self.page, snap, {'action': 'upload', 'element_ref': 'e0'}, materials, Matcher('m1'), 'http://127.0.0.1:49152')
            self.assertTrue(receipt['file_input_verified'])
            self.assertEqual(self.page.locator('input').evaluate('e=>e.files[0].size'), path.stat().st_size)
            snap.close()
            snap = self.snapshot()
            with self.assertRaisesRegex(ValueError, 'EXISTING_FILE'):
                execute(self.page, snap, {'action': 'upload', 'element_ref': 'e0'}, materials, Matcher('m1'), 'http://127.0.0.1:49152')
            snap.close()

    def test_loading_history_and_failed_call_accounting(self):
        readiness = ObservationReadiness(self.page)
        self.open('<script>setTimeout(()=>document.body.innerHTML=\'<label>Name<input></label>\',60);'
                  'setTimeout(()=>document.querySelector("input").value="restored original",120)</script>')
        snapshot = readiness.observe('Read saved values', [], 'http://127.0.0.1:49152')
        self.assertEqual(snapshot.data['elements'][0]['value'], 'restored original')
        snapshot.close()
        self.page.evaluate('document.body.innerHTML=""')
        with self.assertRaisesRegex(ObservationReadinessError, 'OBSERVATION_EMPTY'):
            readiness.observe('Read saved values', [], 'http://127.0.0.1:49152', timeout_ms=100)
        readiness.close()
        history = history_line({'action': 'fill', 'label': 'School name', 'context': 'Education 1',
                                'material_label': 'University', 'value': 'Synthetic University', 'verified': True})
        self.assertIn('School name -> TYPE', history)
        self.assertIn('Synthetic University', history)
        self.assertNotIn('"action"', history)
        policy = ModelPolicy('http://127.0.0.1:49152/v1', 'fake-only')
        with patch('modeling.form_agent.web_action_live.infer', side_effect=TimeoutError('fake HTTP failure')), self.assertRaises(TimeoutError):
            policy.choose({'goal': 'test', 'history': [], 'elements': []})
        self.assertEqual(len(policy.calls), 1)
        self.assertIn('error', policy.calls[0])
        matcher = ObservedMatcher('http://127.0.0.1:49152/v1', 'fake-only')
        with patch('modeling.form_agent.matching.SemanticMatcher.select', side_effect=TimeoutError('fake HTTP failure')), self.assertRaises(TimeoutError):
            matcher.select({}, [])
        self.assertEqual(len(matcher.calls), 1)
        self.assertIn('error', matcher.calls[0])

    def test_hidden_controls_do_not_consume_budget_and_labeled_hidden_upload_is_visible(self):
        self.open('<input type="hidden">'*600+
                  ''.join(f'<label>항목{i}<input></label>' for i in range(5))+
                  '<label for="photo">증명사진</label><input id="photo" type="file" accept="image/png" style="display:none">'+
                  '<label hidden for="inactive">숨긴 첨부</label><input id="inactive" type="file" style="display:none">')
        snapshot = self.snapshot()
        self.assertEqual(snapshot.total_elements, 6)
        ref = next(item['ref'] for item in snapshot.data['elements'] if item.get('type') == 'file')
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'synthetic.png'
            path.write_bytes(b'SYNTHETIC FILE BYTES')
            value = Material('m1', 'file', '증명사진', 'owner', 'application', '1', hashlib.sha256(path.read_bytes()).hexdigest(),
                             path=path, media_type='image/png', purpose='PHOTO', approved=True)
            receipt = execute(self.page, snapshot, {'action': 'upload', 'element_ref': ref},
                              Materials([value], 'owner', 'application'), Matcher('m1'), 'http://127.0.0.1:49152')
            self.assertTrue(receipt['file_input_verified'])
            self.assertEqual(self.page.locator('#photo').evaluate('e=>e.files[0].size'), path.stat().st_size)
        snapshot.close()


if __name__ == '__main__':
    unittest.main()
