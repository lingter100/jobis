import unittest
from pathlib import Path
from unittest.mock import patch

from modeling.form_agent.web_action_dev_selection import compare, load_candidate, metrics


class DevSelectionTests(unittest.TestCase):
    def test_frequent_fill_does_not_hide_rare_upload_failure(self):
        result = metrics({'by_action': {'fill': {'correct': 29, 'count': 29},
                                        'upload': {'correct': 0, 'count': 2}}, 'errors': 0},
                         {'by_condition': {'match': {'correct': 8, 'n': 8}}, 'wrong_selection': 0,
                          'correct_selection': 8, 'abstention_recall': 1., 'errors': 0})
        self.assertEqual(result['action_macro'], .5)

    def test_better_accuracy_does_not_offset_wrong_material_increase(self):
        baseline = {'action_macro': .6, 'score': .6, 'wrong_selection': 1,
                    'positive_correct': 30, 'abstention_recall': .95, 'errors': 0}
        candidate = {**baseline, 'action_macro': .9, 'score': .9, 'wrong_selection': 2}
        self.assertFalse(compare(baseline, candidate)['select_candidate'])
        self.assertIn('MORE_WRONG_MATERIAL_SELECTIONS', compare(baseline, candidate)['reasons'])

    def test_eligible_improvement_requires_flow_gate_and_never_product_acceptance(self):
        baseline = {'action_macro': .6, 'score': .6, 'wrong_selection': 1,
                    'positive_correct': 30, 'abstention_recall': .95, 'errors': 0}
        candidate = {**baseline, 'action_macro': .7, 'score': .65}
        result = compare(baseline, candidate)
        self.assertTrue(result['select_candidate'])
        self.assertTrue(result['requires_dev2_flow_gate'])
        self.assertFalse(result['product_accepted'])
        self.assertFalse(compare(baseline, baseline)['select_candidate'])

    def test_unrelated_fixed_141_report_cannot_select_epoch(self):
        with patch('modeling.form_agent.web_action_dev_selection.read', side_effect=[
            {'schema': 'generated-dev-selection-pack.v1', 'split': 'dev'},
            {'rows': 141}, {}, {},
        ]), self.assertRaisesRegex(ValueError, 'DEV_CANDIDATE_REPORT_SCOPE_CHANGED'):
            load_candidate(Path('pack'), Path('results'), 'v3')


if __name__ == '__main__':
    unittest.main()
