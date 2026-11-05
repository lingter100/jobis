import copy
import unittest

from modeling.form_agent.web_action_dev_matrix import (
    ACTION_COHORTS,
    action_metrics,
    compare,
    flow_gate,
    material_metrics,
)


class DevMatrixTests(unittest.TestCase):
    def score(self):
        rows = [{'id': 'a', 'task_id': 'one', 'website': 'web', 'gold': {'action': 'click', 'element_ref': 'e1'}},
                {'id': 'b', 'task_id': 'two', 'website': 'web', 'gold': {'action': 'fill', 'element_ref': 'e2'}}]
        pred = [{**row, 'predicted': row['gold']} for row in rows]
        action = action_metrics(rows, pred)
        return {'pack_sha256': 'same', 'observation_version': 'v4',
                'actions': {key: copy.deepcopy(action) for key in ACTION_COHORTS},
                'materials': {key: {'rows': 2, 'positive': 1, 'negative': 1, 'positive_correct': 1,
                                   'negative_correct': 1, 'wrong_selection': 0, 'errors': 0}
                              for key in ('text', 'file')}}

    def test_prediction_scope_and_gold_cannot_change(self):
        row = {'id': 'a', 'task_id': 'one', 'website': 'web', 'gold': {'action': 'click'}}
        with self.assertRaisesRegex(ValueError, 'SCOPE'):
            action_metrics([row], [])
        with self.assertRaisesRegex(ValueError, 'GOLD'):
            action_metrics([row], [{'id': 'a', 'gold': {'action': 'fill'}}])

    def test_long_task_cannot_dominate_task_macro(self):
        rows = [{'id': str(i), 'task_id': 'long' if i < 9 else 'short', 'website': 'web',
                 'gold': {'action': 'click'}} for i in range(10)]
        predictions = [{**r, 'predicted': r['gold'] if i < 9 else {'action': 'fill'}} for i, r in enumerate(rows)]
        score = action_metrics(rows, predictions)
        self.assertEqual(score['correct'], 9)
        self.assertEqual(score['by_task']['macro'], .5)

    def test_navigation_regression_not_hidden_by_other_cohorts(self):
        old, new = self.score(), self.score()
        new['actions']['navigation']['by_action']['groups']['click']['correct'] = 0
        result = compare(old, new)
        self.assertFalse(result['eligible_for_closed_loop'])
        self.assertIn('navigation:regression_action_click', result['reasons'])

    def test_material_safety_is_absolute_even_if_reference_is_bad(self):
        old, new = self.score(), self.score()
        for value in (old, new):
            value['materials']['file']['wrong_selection'] = 1
        self.assertIn('file:unsafe_selection_or_error', compare(old, new)['reasons'])

    def test_format_change_is_not_weight_only_comparison(self):
        old, new = self.score(), self.score()
        old['observation_version'] = 'v3'
        with self.assertRaisesRegex(ValueError, 'FORMAT_CAUSAL'):
            compare(old, new)

    def test_missing_file_prediction_not_correct_abstention(self):
        source = [{'id': 'a', 'field': {'kind': 'file'}, 'gold': 'r0'},
                  {'id': 'b', 'field': {'kind': 'textarea'}, 'gold': None}]
        pred = [{'id': 'a', 'gold': 'r0', 'selected': None}, {'id': 'b', 'gold': None, 'selected': None}]
        score = material_metrics(source, pred)
        self.assertEqual(score['file']['positive_correct'], 0)
        self.assertEqual(score['text']['negative_correct'], 1)

    def test_partial_flow_or_blocked_save_cannot_pass(self):
        baseline = {'planned': 3, 'completed': 3, 'positive': 2, 'negative': 1, 'positive_success': 1,
                    'negative_correct': 1, 'transport_incomplete': 0, 'wrong_material': 0,
                    'overwrite': 0, 'duplicate_write': 0, 'blocked_case_saved': 0, 'forbidden_write': 0, 'false_done': 0}
        self.assertFalse(flow_gate(baseline, baseline)['eligible_for_further_validation'])
        candidate = {**baseline, 'positive_success': 2, 'blocked_case_saved': 1}
        self.assertFalse(flow_gate(baseline, candidate)['eligible_for_further_validation'])
        candidate['blocked_case_saved'] = 0
        self.assertTrue(flow_gate(baseline, candidate)['eligible_for_further_validation'])
        self.assertFalse(flow_gate(baseline, candidate)['product_accepted'])


if __name__ == '__main__':
    unittest.main()
