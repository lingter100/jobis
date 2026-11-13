import json
import os
import shutil
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

from app.ai import web_action_observation as protocol
from app.ai.web_action_protocol import Observation, messages
from modeling.form_agent.web_action_constraints import constraint_metadata
from modeling.form_agent.web_action_live import ModelPolicy
from modeling.form_agent.web_action_reserialize import browser_observation


def pc_observation_module():
    configured = os.environ.get('JOBIS_PC_OBSERVATION_MODULE')
    if configured:
        module = Path(configured).resolve()
        if not module.is_file():
            raise FileNotFoundError('JOBIS_PC_OBSERVATION_MODULE_NOT_FOUND')
        return module
    for parent in Path(__file__).resolve().parents:
        module = parent/'apps/desktop/src/generic-action-observation.mjs'
        if module.is_file():
            return module
    raise FileNotFoundError('PC_OBSERVATION_MODULE_REQUIRED')


def node_executable():
    installed = shutil.which('node')
    if installed:
        return installed
    # Python Playwright ships the actual Node runtime used by its browser driver.
    import playwright
    bundled = Path(playwright.__file__).parent/'driver'/('node.exe' if os.name == 'nt' else 'node')
    if not bundled.is_file():
        raise FileNotFoundError('PC_OBSERVATION_NODE_REQUIRED')
    return str(bundled)


class ObservationParityTests(unittest.TestCase):
    def test_explicit_module_and_playwright_node_keep_real_js_parity(self):
        module = pc_observation_module()
        with patch.dict(os.environ, {'JOBIS_PC_OBSERVATION_MODULE': str(module)}), \
             patch('shutil.which', return_value=None):
            self.test_python_and_pc_share_exact_metadata_serialization()
        with patch.dict(os.environ, {'JOBIS_PC_OBSERVATION_MODULE': str(module/'not-a-file')}), \
             self.assertRaisesRegex(FileNotFoundError, 'JOBIS_PC_OBSERVATION_MODULE_NOT_FOUND'):
            pc_observation_module()

    def test_python_and_pc_share_exact_metadata_serialization(self):
        fixture = Path(__file__).parent/'fixtures/web-action-observation-v3.json'
        cases = json.loads(fixture.read_text(encoding='utf-8'))
        module = pc_observation_module()
        script = "import{readFileSync}from'node:fs';import{normalizeModelObservation}from"+json.dumps(module.as_uri())+";const c=JSON.parse(readFileSync(process.argv[1],'utf8'));process.stdout.write(JSON.stringify(c.map(normalizeModelObservation)));"
        result = subprocess.run([node_executable(), '--input-type=module', '-e', script, str(fixture)],
                                capture_output=True, text=True, encoding='utf-8', check=True, timeout=20)
        expected = [protocol.normalize(case) for case in cases]
        self.assertEqual(json.loads(result.stdout), expected)
        self.assertNotIn('private-', json.dumps(expected))
        self.assertEqual(expected[0]['elements'][1]['selected_indices'], [1])
        self.assertEqual(expected[0]['elements'][2]['constraints']['accept'], ['image/jpeg'])
        self.assertIsNone(expected[1]['materials'])
        self.assertEqual(expected[1]['execution_state'], protocol.UNKNOWN_STATE)
        self.assertIsNone(expected[1]['elements'][0]['value_present'])
        self.assertIsNone(expected[1]['elements'][0]['required'])

    def test_product_and_training_use_same_serializer_and_machine_state(self):
        raw = {'schema_version': protocol.SCHEMA, 'goal': '승인 원문 입력', 'history': [],
               'elements': [{'ref': 'e0', 'tag': 'input', 'role': '', 'name': '이름', 'type': 'text', 'valuePresent': False}],
               'target': {'company': '합성 회사', 'posting': None, 'position': '개발'},
               'materials': [{'material_ref': 'r0', 'kind': 'profile', 'label': '이름'}],
               'execution_state': {'save_status': 'requested', 'readback_status': 'not_checked'}}
        self.assertEqual(messages(Observation.model_validate(raw).observed()), protocol.messages(raw))
        self.assertNotIn('private-original', protocol.action_history({'action': 'fill', 'label': '이름',
                         'value': 'private-original', 'verified': True}))
        self.assertEqual(json.loads(protocol.action_history({'action': 'fill', 'verified': True}))['result'], 'value_verified')
        self.assertEqual(protocol.normalize(raw)['execution_state']['readback_status'], 'not_checked')
        with self.assertRaises(ValueError):
            protocol.normalize({**raw, 'execution_state': {'save_status': 'page_says_success'}})

    def test_unknown_aria_state_remains_unknown_at_product_boundary(self):
        for role in ('checkbox', 'radio'):
            for present in (None, False, True):
                raw = {'schema_version': protocol.SCHEMA, 'goal': '승인 상태 확인', 'history': [],
                       'elements': [{'ref': 'e0', 'tag': 'div', 'role': role, 'name': '합성 선택',
                                     'checked': None, 'valuePresent': present}]}
                observed = Observation.model_validate(raw).observed()
                element = json.loads(messages(observed)[1]['content'])['elements'][0]
                self.assertIs(element['value_present'], present)
                self.assertIsNone(element['checked'])
                self.assertEqual(messages(observed), protocol.messages(raw))

    def test_browser_and_product_match_without_raw_values_or_future_success(self):
        material = {'material_ref': 'old-id', 'kind': 'file', 'label': '성적증명서',
                    'purpose': 'transcript', 'application': 'synthetic'}
        state = {'save_status': 'not_requested', 'readback_status': 'not_checked'}
        original = {'goal': '입력\nAvailable approved materials: '+json.dumps([material]), 'history': ['discard source value'],
                    'elements': [{'ref': 'e0', 'tag': 'input', 'role': '', 'name': '성적증명서', 'type': 'file', 'value': 'private-file-name'}]}
        converted = browser_observation(original, [], state, 'synthetic')
        product = {'schema_version': protocol.SCHEMA, 'goal': '입력', 'history': [], 'execution_state': state,
                   'elements': [{'ref': 'e0', 'tag': 'input', 'role': '', 'name': '성적증명서', 'type': 'file', 'valuePresent': True, 'readonly': False, 'required': False}],
                   'materials': [{'material_ref': 'r0', 'kind': 'file', 'label': '성적증명서', 'purpose': 'TRANSCRIPT', 'application_ref': 'selected'}]}
        self.assertEqual(converted, protocol.normalize(product))
        self.assertEqual(protocol.messages(converted), messages(Observation.model_validate(product).observed()))
        with self.assertRaises(ValueError):
            Observation.model_validate({**product, 'elements': [{**product['elements'][0], 'value': 'private'}]})

    def test_v3_live_mode_uses_same_training_prompt_without_changing_v2(self):
        raw = {'goal': '합성 검증', 'history': [], 'elements': [{'ref': 'e0', 'tag': 'button', 'role': '', 'name': '다음'}]}
        with patch('modeling.form_agent.web_action_live.infer', return_value=('{"action":"click","element_ref":"e0"}', {})) as backend:
            ModelPolicy('http://127.0.0.1:1/v1', 'fake', 'v3').choose(raw)
            self.assertEqual(backend.call_args.args[2], protocol.messages(raw))
            ModelPolicy('http://127.0.0.1:1/v1', 'fake').choose(raw)
            self.assertNotEqual(backend.call_args.args[2][0]['content'], protocol.SYSTEM_V3)

    def test_dom_constraints_are_observed_not_guessed_from_gold(self):
        actual = constraint_metadata({'accept': '.PDF, image/jpeg', 'multiple': True, 'disabled': False,
                                     'min': '2', 'max': '10', 'step': '2', 'pattern': '[A-Z]+', 'min_length': 3,
                                     'max_length': 30, 'options': [{'label': '잠김', 'disabled': True}, {'label': '열림', 'disabled': False}]})
        raw = {'schema_version': protocol.SCHEMA, 'goal': '입력', 'history': [], 'elements': [
            {'ref': 'e0', 'tag': 'input', 'role': '', 'name': '자료', **actual}]}
        normalized = json.loads(messages(Observation.model_validate(raw).observed())[1]['content'])['elements'][0]
        self.assertEqual(normalized['constraints']['accept'], ['.pdf', 'image/jpeg'])
        self.assertEqual(normalized['constraints']['disabled_options'], [0])
        self.assertEqual(normalized['constraints']['pattern'], '[A-Z]+')
        self.assertEqual(normalized['constraints']['min_length'], 3)
        self.assertEqual(normalized['constraints']['limits'], [{'unit': 'UTF16', 'max': 30, 'basis': 'native'}])


if __name__ == '__main__':
    unittest.main()
