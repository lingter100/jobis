"""새 감독 자료의 실행 가능성·복수 정답·원본 보존 경계."""

import copy
import unittest

from modeling.form_agent.mind2web_positive_data import build_row, combine, compatible, setwise_correct


def task():
    return {'annotation_id': 'task', 'website': 'example', 'confirmed_task': 'Read details',
            'action_reprs': ['prior'], 'actions': [{'action_uid': 'action', 'operation': {'op': 'CLICK'},
                'cleaned_html': '<button backend_node_id="1">Details</button><a backend_node_id="2">Details</a>',
                'pos_candidates': [{'backend_node_id': '1', 'is_top_level_target': True}, {'backend_node_id': '2'}]}]}


class PositiveDataTests(unittest.TestCase):
    def test_original_equivalent_elements_are_not_given_to_model(self):
        row, reason = build_row(task(), 0)
        self.assertIsNone(reason)
        self.assertEqual(len(row['admissible_actions']), 2)
        self.assertTrue(setwise_correct(row, {'action': 'click', 'element_ref': 'e1'}))
        self.assertFalse(setwise_correct(row, {'action': 'fill', 'element_ref': 'e1'}))
        self.assertNotIn('positive', row['messages'][1]['content'])
        self.assertNotIn('backend_node', row['messages'][1]['content'])

    def test_type_select_must_match_real_control(self):
        self.assertTrue(compatible('TYPE', 'input', {'type': 'email'}))
        self.assertFalse(compatible('TYPE', 'input', {'type': 'checkbox'}))
        self.assertFalse(compatible('TYPE', 'textarea', {'readonly': ''}))
        self.assertFalse(compatible('TYPE', 'div', {'role': 'textbox'}))
        self.assertTrue(compatible('TYPE', 'div', {'contenteditable': 'true'}))
        self.assertTrue(compatible('SELECT', 'select', {}))
        self.assertFalse(compatible('SELECT', 'option', {}))

    def test_equivalent_targets_merge_but_disjoint_targets_are_quarantined(self):
        row, _ = build_row(task(), 0)
        alternative = copy.deepcopy(row)
        alternative['id'] = 'other'
        alternative['gold'] = alternative['admissible_actions'][1]
        kept, notes = combine([row], [alternative])
        self.assertEqual(len(kept), 1)
        self.assertEqual(len(kept[0]['admissible_actions']), 2)
        self.assertEqual(notes[0]['reason'], 'shared_acceptable_targets')
        row['admissible_actions'] = [row['gold']]
        alternative['admissible_actions'] = [alternative['gold']]
        kept, notes = combine([row], [alternative])
        self.assertEqual(kept, [])
        self.assertEqual(notes[0]['reason'], 'disjoint_official_or_recorded_targets')


if __name__ == '__main__':
    unittest.main()
