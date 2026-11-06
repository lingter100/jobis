import json
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from modeling.form_agent.web_action_dev_matrix_remote import KST, check_gate, sha, verify


class RemoteMatrixTest(unittest.TestCase):
    def test_input_bytes_are_checked_before_execution(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'data.json').write_text('{}', encoding='utf-8')
            manifest = {'schema': 'balanced-dev-remote.v1', 'test_read': False, 'files': {'data.json': sha(root/'data.json')}}
            (root/'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')
            self.assertEqual(verify(root), manifest)
            (root/'data.json').write_text('{"changed": true}', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'REMOTE_INPUT_OR_CODE_CHANGED'):
                verify(root)

    def test_only_verified_local_model_identity_is_allowed(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/'gate.json'
            identity = {'model_ref': 'fixed', 'adapter_sha256': 'a'*64}
            gate = {'schema': 'balanced-dev-remote-ready.v1', 'ready': True,
                    'verified_date': datetime.now(KST).date().isoformat(), 'candidates': {'old': {
                        'identity': identity, 'model_root': '/approved/model', 'endpoint': 'http://127.0.0.1:8894/v1'}}}
            path.write_text(json.dumps(gate), encoding='utf-8')
            manifest = {'candidates': {'old': {'identity': identity}}}
            self.assertEqual(check_gate(path, manifest), gate)
            gate['candidates']['old']['identity'] = {'model_ref': 'different'}
            path.write_text(json.dumps(gate), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'REMOTE_MODEL_SCOPE_CHANGED'):
                check_gate(path, manifest)


if __name__ == '__main__':
    unittest.main()
