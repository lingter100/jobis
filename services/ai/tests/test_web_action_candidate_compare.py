import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from modeling.form_agent import web_action_candidate_compare as compare


class CandidateCompareTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.gate = self.root/'separate-8b-gate.json'
        self.candidate = {'repo_id': 'Qwen/Qwen3-VL-8B-Instruct', 'revision': compare.REVISION}
        shards = [{'name': f'model-{i}.safetensors', 'size': compare.WEIGHT_BYTES//4, 'sha256': str(i)*64} for i in range(4)]
        identity = {**self.candidate, 'model_ref': 'Qwen3-VL-8B-'+compare.REVISION,
                    'family': 'qwen3_vl', 'training_state': 'upstream_instruct', 'served_name': 'jobis-dom4b',
                    'weight_shards': shards, 'weights_digest': compare.digest(shards)}
        self.proof = {'schema': 'cached-8b-ready.v1', 'ready': True,
                      'verified_date': datetime.now(compare.KST).date().isoformat(),
                      'context_limit': 8192, 'endpoint': 'http://127.0.0.1:62507/v1', 'identity': identity}
        compare.write(self.gate, self.proof)

    def test_served_alias_does_not_identify_weights(self):
        gate = compare.check_gate(self.gate, {'candidate': self.candidate})
        self.assertIn(compare.REVISION, gate['identity']['model_ref'])
        self.proof['identity']['family'] = 'qwen3_5'
        compare.write(self.gate, self.proof)
        with self.assertRaisesRegex(ValueError, '8B_NOT_CONFIRMED'):
            compare.check_gate(self.gate, {'candidate': self.candidate})

    def test_shard_revision_and_digest_are_mandatory(self):
        self.proof['identity']['weight_shards'][0]['size'] += 1
        compare.write(self.gate, self.proof)
        with self.assertRaisesRegex(ValueError, 'WEIGHT_PROOF_MISSING'):
            compare.check_gate(self.gate, {'candidate': self.candidate})
        self.proof['identity']['weight_shards'][0]['size'] -= 1
        self.proof['ready'] = False
        compare.write(self.gate, self.proof)
        with self.assertRaisesRegex(ValueError, '8B_NOT_CONFIRMED'):
            compare.check_gate(self.gate, {'candidate': self.candidate})

    def test_code_manifest_checks_only_code(self):
        root = self.root/'code'
        root.mkdir()
        (root/'frozen.py').write_text('CODE = True', encoding='utf-8')
        compare.write(root/'FILES.json', [{'path': 'frozen.py', 'sha256': compare.sha(root/'frozen.py')}])
        suite = {'code_root': str(root), 'code_manifest_sha256': compare.sha(root/'FILES.json')}
        self.assertEqual(compare.check_code(suite), 1)
        (root/'frozen.py').write_text('CODE = False', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'FROZEN_CODE_CHANGED'):
            compare.check_code(suite)

    def test_existing_modules_and_exact_material_policy_are_reused(self):
        for name in compare.COUNTS:
            suite = {'module': compare.MODULES[name], 'input_path': 'frozen-input', 'max_steps': 50, 'policy': 'single'}
            command = compare.command(name, suite, self.proof, self.root/'out', 'python', 'chromium')
            self.assertEqual(command[:3], ['python', '-m', 'modeling.form_agent.'+compare.MODULES[name]])
            self.assertIn('--model-ref', command)
            self.assertIn(self.proof['identity']['model_ref'], command)
            if name == 'material80':
                self.assertEqual(command[command.index('--policy')+1], 'single')
                self.assertNotIn('--source', command)  # 평가 데이터를 새로 만드는 경로 금지

    def test_product_80_and_live_completion_denominators_are_distinct(self):
        ref = self.proof['identity']['model_ref']
        self.assertTrue(compare.complete_report({'model_ref': ref, 'cases': 80, 'model_calls': 72,
                                                 'inference_requests': 72,
                                                 'no_candidate_cases': 8}, 'material80', ref))
        self.assertFalse(compare.complete_report({'model_ref': ref, 'cases': 80, 'model_calls': 80,
                                                  'no_candidate_cases': 0}, 'material80', ref))
        report = {'model_ref': ref, 'complete': True, 'planned_cases': 16, 'completed_cases': 16,
                  'remaining_case_ids': [], 'transport_incomplete': 1}
        self.assertFalse(compare.complete_report(report, 'live16', ref))
        report['transport_incomplete'] = 0
        self.assertTrue(compare.complete_report(report, 'live16', ref))

    def test_configuration_rejection_is_not_completed_model_evaluation(self):
        ref = self.proof['identity']['model_ref']
        # 실제 8B 시도: model_ref의 @가 기존 API 문법에 거절되어 72문항의
        # ASGI 응답만 생겼고, 모델로 전달된 요청은 0이었다.
        report = {'model_ref': ref, 'cases': 80, 'model_calls': 72,
                  'no_candidate_cases': 8, 'inference_requests': 0, 'errors': 72}
        self.assertFalse(compare.complete_report(report, 'material80', ref))
        report.pop('inference_requests')
        self.assertFalse(compare.complete_report(report, 'material80', ref))

    def test_baseline_must_share_input_and_material_policy(self):
        report = self.root/'report.json'
        compare.write(report, {'data_sha256': 'a'*64, 'policy': 'single'})
        suite = {'input_sha256': 'a'*64, 'policy': 'single'}
        compare.check_baseline_inputs(report, 'material80', suite)
        suite['policy'] = 'order_consensus'
        with self.assertRaisesRegex(ValueError, 'BASELINE_INPUT_OR_POLICY_DIFFERS'):
            compare.check_baseline_inputs(report, 'material80', suite)


if __name__ == '__main__':
    unittest.main()
