import copy
import json
import tempfile
import unittest
from pathlib import Path

from modeling.form_agent import web_action_refinement_compare as compare


def action(correct):
    return {'exact': correct, 'errors': 0, 'by_action': {'fill': {'count': 47, 'correct': correct}}}


def material():
    return {'errors': 0, 'correct_selection': 59, 'correct_abstention': 48, 'wrong_selection': 0,
            'by_condition': {'positive': {'n': 67, 'correct': 59}, 'negative': {'n': 48, 'correct': 48}}}


class RefinementSupervisorTests(unittest.TestCase):
    def setUp(self):
        self.plan = {'baseline_actions': {'v3': action(37), 'v4': action(25)}, 'baseline_materials': material()}

    def test_improving_old_v4_but_regressing_product_is_rejected(self):
        result = compare.selection(self.plan, action(37), action(30), material())
        self.assertFalse(result['eligible_for_dev_flow'])
        self.assertIn('ACTUAL_V3_PRODUCT_BASELINE_REGRESSION', result['reasons'])

    def test_more_wrong_materials_cannot_be_offset_by_action_gain(self):
        candidate = {**material(), 'wrong_selection': 1}
        result = compare.selection(self.plan, action(47), action(47), candidate)
        self.assertFalse(result['eligible_for_dev_flow'])
        self.assertIn('MORE_WRONG_MATERIAL_SELECTIONS', result['reasons'])

    def test_safe_improvement_only_unlocks_flow_not_product(self):
        result = compare.selection(self.plan, action(38), action(39), material())
        self.assertTrue(result['eligible_for_dev_flow'])
        self.assertFalse(result['product_accepted'])
        self.assertFalse(compare.selection(self.plan, action(37), action(37), material())['eligible_for_dev_flow'])

    def test_correct_abstention_regression_rejected(self):
        candidate = copy.deepcopy(material())
        candidate['correct_abstention'] -= 1
        self.assertFalse(compare.selection(self.plan, action(47), action(47), candidate)['eligible_for_dev_flow'])

    def test_started_output_is_not_reexecuted(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            compare.save(root/'actions-v3.receipt.json', {'status': 'started', 'identity_sha256': 'x'})
            with self.assertRaisesRegex(ValueError, 'NO_REPEAT'):
                compare.existing_receipt(root, 'actions-v3', 'x')

    def test_completed_output_requires_identical_report(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'materials').mkdir()
            report = root/'materials/report.json'
            compare.save(report, {'correct': 107})
            compare.save(root/'materials.receipt.json', {'status': 'complete', 'identity_sha256': 'x',
                                                       'report_sha256': compare.sha(report)})
            self.assertEqual(compare.existing_receipt(root, 'materials', 'x'), {'correct': 107})
            compare.save(report, {'correct': 108})
            with self.assertRaises(ValueError):
                compare.existing_receipt(root, 'materials', 'x')

    def test_false_gate_cannot_authorize_requests(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/'gate.json'
            path.write_text(json.dumps({'ready': False}), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'NOT_READY'):
                compare.ready(path, 'candidate')

    def test_frozen_code_change_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            path = root/'evaluator.py'
            path.write_text('old', encoding='utf-8')
            proof = {'code_root': str(root), 'code_sha256': {'evaluator.py': compare.sha(path)}}
            compare.code_verify(proof)
            path.write_text('changed', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'CODE_CHANGED'):
                compare.code_verify(proof)


if __name__ == '__main__':
    unittest.main()
