import importlib.util
import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

SPEC = importlib.util.spec_from_file_location('matrix_run', Path(__file__).parents[1]/'modeling/form_agent/web_action_dev_matrix_run.py')
run = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(run)


class MatrixGateTests(unittest.TestCase):
    def test_identity_and_loopback_gate_checked_before_inference(self):
        identity = {'model_ref': 'verified', 'adapter_sha256': 'a'*64}
        plan = {'candidates': {'old': {'identity': identity}}}
        gate = {'schema': 'balanced-dev-ready.v1', 'ready': True,
                'verified_date': datetime.now(run.KST).date().isoformat(),
                'candidates': {'old': {'endpoint': 'http://127.0.0.1:1234/v1', 'identity': identity}}}
        with tempfile.TemporaryDirectory() as root:
            path = Path(root)/'gate.json'
            path.write_text(json.dumps(gate), encoding='utf-8')
            self.assertEqual(run.verify_gate(path, plan), gate)
            gate['candidates']['old']['endpoint'] = 'https://external.invalid/v1'
            path.write_text(json.dumps(gate), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'IDENTITY_CHANGED'):
                run.verify_gate(path, plan)
            gate['ready'] = False
            path.write_text(json.dumps(gate), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'NOT_READY'):
                run.verify_gate(path, plan)

    def test_existing_output_stops_before_any_model_calls(self):
        with tempfile.TemporaryDirectory() as root:
            output = Path(root)/'existing'
            output.mkdir()
            with self.assertRaisesRegex(ValueError, 'OUTPUT_OR_PLAN'):
                run.execute(Path(root)/'no-plan', 'unused', Path(root)/'no-gate', output)


if __name__ == '__main__':
    unittest.main()
