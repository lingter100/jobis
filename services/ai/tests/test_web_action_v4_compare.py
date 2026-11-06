import json
import tempfile
import unittest
import zipfile
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from modeling.form_agent import web_action_v4_compare as compare


class ComparisonGateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.gate = self.root/'gate.json'
        self.model_ref = 'synthetic-frozen-model'
        compare.save(self.gate, {
            'run': 'mixed-actions-20261104-v3b', 'offline_complete': True,
            'verified_date': datetime.now(compare.KST).date().isoformat(),
            'endpoint': 'http://127.0.0.1:62507/v1',
            'identity': {'model_ref': self.model_ref, 'served_name': 'synthetic',
                         'adapter_sha256': 'a'*64, 'training_report_sha256': 'b'*64}})
        self.reports = {kind: self.root/(kind+'.json') for kind in ('offline', 'live', 'complex')}
        compare.save(self.reports['offline'], {'rows': 141, 'exact': 1, 'errors': 0, 'model_ref': self.model_ref})
        for kind, count in [('live', 16), ('complex', 8)]:
            compare.save(self.reports[kind], {
                'model_ref': self.model_ref, 'complete': True, 'planned_cases': count, 'completed_cases': count,
                'results': [{} for _ in range(count)], 'remaining_case_ids': [], 'transport_incomplete': 0})

    def test_gate_requires_complete_same_candidate_and_preserves_proof(self):
        with patch('urllib.request.urlopen', side_effect=AssertionError('NO_NETWORK')):
            gate, proof = compare.check_ready(self.gate, self.reports, self.model_ref)
        self.assertEqual(proof['identity'], gate['identity'])
        self.assertEqual(proof['prior_reports']['complex']['sha256'], compare.sha(self.reports['complex']))
        live = compare.load(self.reports['live'])
        live['transport_incomplete'] = 1
        compare.save(self.reports['live'], live)
        with self.assertRaisesRegex(ValueError, 'PRIOR_LIVE_NOT_COMPLETE'):
            compare.check_ready(self.gate, self.reports, self.model_ref)
        live['transport_incomplete'], live['model_ref'] = 0, 'another'
        compare.save(self.reports['live'], live)
        with self.assertRaisesRegex(ValueError, 'PRIOR_MODEL_DIFFERS'):
            compare.check_ready(self.gate, self.reports, self.model_ref)

    def test_gate_rejects_unproved_candidate_and_external_endpoint(self):
        gate = compare.load(self.gate)
        gate['identity']['adapter_sha256'] = ''
        compare.save(self.gate, gate)
        with self.assertRaisesRegex(ValueError, 'CANDIDATE_PROOF_MISSING'):
            compare.check_ready(self.gate, self.reports, self.model_ref)
        gate['identity']['adapter_sha256'] = 'a'*64
        gate['endpoint'] = 'https://external.invalid/v1'
        compare.save(self.gate, gate)
        with self.assertRaisesRegex(ValueError, 'ENDPOINT_INVALID'):
            compare.check_ready(self.gate, self.reports, self.model_ref)

    def test_completed_result_reuse_requires_same_input_identity_and_report(self):
        path, report = self.root/'result.json', self.root/'report.json'
        self.assertIsNone(compare.completed_result(path, 'input', 'identity', report))
        compare.save(report, {'success': 0})
        compare.save(path, {'input_sha256': 'input', 'identity_sha256': 'identity', 'status': 'completed',
                            'report_sha256': compare.sha(report)})
        self.assertEqual(compare.completed_result(path, 'input', 'identity', report)['status'], 'completed')
        compare.save(report, {'success': 1})
        with self.assertRaisesRegex(ValueError, 'REPORT_CHANGED'):
            compare.completed_result(path, 'input', 'identity', report)
        with self.assertRaisesRegex(ValueError, 'SCOPE_DIFFERS'):
            compare.completed_result(path, 'new-input', 'identity')
        previous = compare.load(path)
        previous['status'] = 'started'
        compare.save(path, previous)
        with self.assertRaisesRegex(ValueError, 'UNCERTAIN_NO_REPEAT'):
            compare.completed_result(path, 'input', 'identity')

    def test_deadline_rejects_even_one_second_after_18_or_next_day(self):
        with patch.object(compare, 'datetime', wraps=datetime) as clock:
            clock.now.return_value = datetime(2026, 11, 4, 14, tzinfo=compare.KST)
            self.assertEqual(compare.parse_deadline('2026-11-04T18:00:00+09:00').hour, 18)
            for value in ['2026-11-04T18:00:01+09:00', '2026-11-05T17:00:00+09:00', '2026-11-04T17:00:00']:
                with self.assertRaisesRegex(ValueError, 'TODAY_BY_18'):
                    compare.parse_deadline(value)
            with self.assertRaises(compare.ComparisonDeadline):
                compare.parse_deadline('2026-11-04T13:00:00+09:00')

    def test_bundle_rejects_traversal_before_writing(self):
        bundle = self.root/'invalid.zip'
        with zipfile.ZipFile(bundle, 'w') as archive:
            archive.writestr('../outside.txt', 'cannot extract')
            archive.writestr('FILES.sha256.json', json.dumps({}))
        destination = self.root/'extracted'
        with self.assertRaisesRegex(ValueError, 'PATH_INVALID'):
            compare.extract_bundle(bundle, compare.sha(bundle), destination)
        self.assertFalse(destination.exists())


if __name__ == '__main__':
    unittest.main()
