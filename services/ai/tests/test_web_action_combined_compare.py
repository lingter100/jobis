import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from urllib.request import Request

from modeling.form_agent import web_action_combined_compare as combined


class CombinedModelBoundaryTests(unittest.TestCase):
    def identity(self, model, char):
        return {'model_ref': model, 'served_name': 'same-alias',
                'adapter_sha256': char*64, 'training_report_sha256': 'c'*64}

    def test_roles_require_distinct_endpoints_and_exact_model_proof(self):
        action, material = self.identity('new-action', 'a'), self.identity('old-material', 'b')
        plan = {'action_identity': action, 'material_identity': material}
        gate = {'schema': 'combined-action-material-dev-ready.v1', 'ready': True,
                'run': 'complex-action-old-material-v1',
                'verified_date': datetime.now(combined.common.KST).date().isoformat(),
                'action': {'endpoint': 'http://127.0.0.1:1234/v1', 'identity': action},
                'material': {'endpoint': 'http://127.0.0.1:1235/v1', 'identity': material}}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/'gate.json'
            combined.common.save(path, gate)
            self.assertEqual(combined.gate_read(path, plan), gate)
            gate['material']['endpoint'] = gate['action']['endpoint']
            combined.common.save(path, gate)
            with self.assertRaisesRegex(ValueError, 'EXPLICIT_ENDPOINTS'):
                combined.gate_read(path, plan)

    def test_schema_name_never_selects_backend(self):
        backend = {'endpoint': 'http://127.0.0.1:1234/v1', 'identity': self.identity('action', 'a')}
        body = {'model': 'same-alias', 'response_format': {'name': 'material_selection'}}
        request = Request(backend['endpoint']+'/chat/completions', data=json.dumps(body).encode())
        combined.route_check(request, backend)
        wrong_endpoint = Request('http://127.0.0.1:1235/v1/chat/completions', data=json.dumps(body).encode())
        with self.assertRaises(combined.common.EvaluationStop):
            combined.route_check(wrong_endpoint, backend)

    def test_model_alias_mismatch_is_not_sent(self):
        backend = {'endpoint': 'http://127.0.0.1:1234/v1', 'identity': self.identity('action', 'a')}
        request = Request(backend['endpoint']+'/chat/completions', data=b'{"model":"other"}')
        with self.assertRaises(combined.common.EvaluationStop):
            combined.route_check(request, backend)

    def test_no_new_flow_at_1750(self):
        self.assertTrue(combined.can_start_case(datetime(2026, 11, 4, 17, 49, 59, tzinfo=combined.common.KST)))
        self.assertFalse(combined.can_start_case(datetime(2026, 11, 4, 17, 50, tzinfo=combined.common.KST)))

    def test_field_kind_alone_selects_fixed_material_role(self):
        self.assertEqual(combined.material_role('file', 'text_new_file_old'), 'file_material')
        for kind in ('input', 'text', 'textarea', 'select', 'checkbox'):
            self.assertEqual(combined.material_role(kind, 'text_new_file_old'), 'text_material')
            self.assertEqual(combined.material_role(kind, 'all_old'), 'material')


if __name__ == '__main__':
    unittest.main()
