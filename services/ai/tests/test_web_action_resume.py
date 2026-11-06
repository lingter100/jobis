"""통신 중단의 체크포인트 보존을 시험한다. 모델 정확도·브라우저 성공 시험이 아니다."""

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

from modeling.form_agent.web_action_live import evaluate, transport_error, write_json


class ResumeTests(unittest.TestCase):
    def test_transport_pauses_and_resume_preserves_completed_case(self):
        self.assertTrue(transport_error(HTTPError('http://localhost', 503, 'unavailable', {}, None)))
        self.assertFalse(transport_error(ValueError('ACTION_SCHEMA_INVALID')))
        calls = []

        def fake_run(_browser, _base, case, out, *_args, **_kwargs):
            calls.append(case['id'])
            incomplete = len(calls) == 2
            result = {'case_id': case['id'], 'terminal_action': None, 'error': 'TimeoutError:timed out' if incomplete else None,
                      'evaluation_status': 'incomplete_transport' if incomplete else 'completed', 'success': not incomplete,
                      'observation_ready': True, 'verification': {'success': not incomplete}, 'seconds': 1,
                      'action_model_calls': 1, 'material_model_calls': 0}
            out.mkdir(parents=True)
            write_json(out/'result.json', result)
            return result

        browser = SimpleNamespace(close=lambda: None)
        playwright = MagicMock()
        playwright.return_value.__enter__.return_value.chromium.launch.return_value = browser
        server = SimpleNamespace(server_port=49152, metrics={}, serve_forever=lambda: None,
                                 shutdown=lambda: None, server_close=lambda: None)
        with tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parents[1]) as temporary, \
                patch('playwright.sync_api.sync_playwright', playwright), \
                patch('modeling.form_agent.web_action_cases.server_for', return_value=server), \
                patch('modeling.form_agent.web_action_live.run_case', side_effect=fake_run):
            root = Path(temporary)
            cases = root/'cases'
            cases.mkdir()
            write_json(cases/'manifest.json', {'cases': [{'id': 'case-a'}, {'id': 'case-b'}]})
            out = root/'run'
            first = evaluate(cases, out, 'http://127.0.0.1:49152/v1', 'fake-model', 'fake-v1')
            self.assertTrue(first['paused'])
            self.assertEqual(first['accuracy_denominator'], 1)
            completed_bytes = (out/'case-a/result.json').read_bytes()
            interrupted_bytes = (out/'case-b/result.json').read_bytes()
            resumed = evaluate(cases, None, 'http://127.0.0.1:49152/v1', 'fake-model', 'fake-v1', resume_out=out)
            self.assertEqual(calls, ['case-a', 'case-b', 'case-b'])
            self.assertTrue(resumed['complete'])
            self.assertEqual(resumed['accuracy_denominator'], 2)
            self.assertEqual((out/'case-a/result.json').read_bytes(), completed_bytes)
            self.assertEqual((out/'case-b/result.json').read_bytes(), interrupted_bytes)
            checkpoint = json.loads((out/'checkpoint.json').read_text())
            self.assertTrue(checkpoint['cases']['case-b']['result_path'].startswith('attempts/resume-'))
            with self.assertRaisesRegex(ValueError, 'RESUME_EXPERIMENT_MISMATCH'):
                evaluate(cases, None, 'http://127.0.0.1:49152/v1', 'fake-model', 'different-model', resume_out=out)


if __name__ == '__main__':
    unittest.main()
