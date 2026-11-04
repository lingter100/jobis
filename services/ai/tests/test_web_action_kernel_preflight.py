import hashlib
import json
import sys
import tempfile
import unittest
from argparse import Namespace
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from modeling.form_agent import web_action_kernel_preflight as preflight


class KernelPreparationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.data = self.root/'data'
        self.data.mkdir()

    def source(self):
        rows = []
        for index in range(5):
            messages = [{'role': 'user', 'content': 'synthetic '*index}]
            gold = {'action': 'click', 'element_ref': 'e0'}
            source = {'split': 'train', 'messages': messages, 'gold': gold, 'completion': json.dumps(gold)}
            rows.append({'id': str(index), 'split': 'train', 'task_kind': 'action', 'messages': messages,
                         'input_sha256': hashlib.sha256(json.dumps(messages, ensure_ascii=False, sort_keys=True).encode()).hexdigest(),
                         'completion': source['completion'], 'source_row': source})
        (self.data/'train.jsonl').write_text(''.join(json.dumps(row)+'\n' for row in rows), encoding='utf-8')
        preflight.save(self.data/'report.json', {
            'schema': 'web-action-material-mix.v4-experiment', 'original_splits_preserved': True,
            'test_read': False, 'labels_changed': 0, 'truncated_rows': 0, 'rows': {'train': 5},
            'data_sha256': {'train': preflight.sha(self.data/'train.jsonl')}})
        return rows

    def test_reads_only_train_and_fixes_sample_selection_without_gpu(self):
        self.source()
        original = Path.read_bytes

        def checked_read(path):
            self.assertNotIn(path.name, {'dev.jsonl', 'test.jsonl'})
            return original(path)

        with patch.object(Path, 'read_bytes', checked_read), patch.object(preflight, 'gpu_memory', side_effect=AssertionError('GPU forbidden')):
            rows, proof = preflight.train_samples(self.data, preflight.sha(self.data/'report.json'))
        self.assertEqual([row['id'] for row in rows], ['1', '2', '4'])
        self.assertIs(proof['validation_read'], False)
        self.assertIs(proof['test_read'], False)

    def test_changed_train_hash_or_split_is_rejected(self):
        rows = self.source()
        report_sha = preflight.sha(self.data/'report.json')
        rows[0]['split'] = 'dev'
        (self.data/'train.jsonl').write_text(''.join(json.dumps(row)+'\n' for row in rows), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'TRAIN_HASH_CHANGED'):
            preflight.train_samples(self.data, report_sha)
        report = json.loads((self.data/'report.json').read_text(encoding='utf-8'))
        report['data_sha256']['train'] = preflight.sha(self.data/'train.jsonl')
        preflight.save(self.data/'report.json', report)
        with self.assertRaisesRegex(ValueError, 'TRAIN_SPLIT_CHANGED'):
            preflight.train_samples(self.data, preflight.sha(self.data/'report.json'))

    def test_tiny_failure_is_not_full_model_authorization(self):
        path = self.root/'tiny.json'
        preflight.save(path, {'schema': 'fla-tiny-qwen-lora.v1', 'passed': False, 'full_4b_tested': False,
                              'gradient_relative_l2': .001})
        with self.assertRaisesRegex(ValueError, 'TINY_PROOF_MISSING'):
            preflight.check_tiny(path)
        proof = json.loads(path.read_text(encoding='utf-8'))
        proof['passed'] = True
        preflight.save(path, proof)
        self.assertEqual(preflight.check_tiny(path), preflight.sha(path))

    def test_execution_requires_own_environment_budget_and_separate_output(self):
        args = Namespace(fast_env=Path(sys.prefix), torch_cap_gib=26., process_cap_gib=30.,
                         model=self.root/'model', data=self.data, out=self.root/'result',
                         deadline='2026-11-04T18:00:00+09:00')
        with patch.dict('os.environ', {'CUDA_VISIBLE_DEVICES': '0'}), patch.object(preflight, 'datetime', wraps=datetime) as clock:
            clock.now.return_value = datetime(2026, 11, 4, 14, tzinfo=preflight.KST)
            self.assertEqual(preflight.validate_execution(args).hour, 18)
            args.torch_cap_gib = 30.
            with self.assertRaisesRegex(ValueError, 'MEMORY_CAP_INVALID'):
                preflight.validate_execution(args)
            args.torch_cap_gib = 26.
            args.out = args.model/'result'
            with self.assertRaisesRegex(ValueError, 'MUST_NOT_TOUCH_SOURCES'):
                preflight.validate_execution(args)

    def test_dispatch_inspection_requires_fla_implementation(self):
        def reference():
            return None

        def make_dispatch(implementation):
            def dispatcher():
                return implementation()
            dispatcher.__wrapped__ = reference
            return dispatcher

        def fake_fla():
            return None
        fake_fla.__module__ = 'fla.ops.gated_delta_rule'
        self.assertIs(preflight.find_fla(make_dispatch(fake_fla)), fake_fla)
        with self.assertRaisesRegex(ValueError, 'FLA_DISPATCH_NOT_ACTIVE'):
            preflight.find_fla(make_dispatch(reference))


if __name__ == '__main__':
    unittest.main()
