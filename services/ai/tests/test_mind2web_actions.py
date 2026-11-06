import copy
import unittest

from modeling.form_agent.mind2web_actions import REVISION, compact_html, convert, rank_candidates, split_for
from modeling.form_agent.web_actions import validate_action


class ActionDataTests(unittest.TestCase):
    def fixture(self):
        return {'source_revision': REVISION, 'source_split': 'train', 'id': 'sample', 'action_uid': 'a',
                'website': 'synthetic', 'task_id': 't', 'input': {'goal': 'Find trains to Boston', 'history': [],
                'observation': {'html': '<label for="q">Destination</label><input id="q" backend_node_id="1"><button backend_node_id="2">Search</button>'}},
                'target': {'node_id': '1', 'operation': 'TYPE', 'value': 'Boston'}}

    def test_observation_does_not_change_when_answer_changes(self):
        first = self.fixture()
        second = copy.deepcopy(first)
        second['target'] = {'node_id': '2', 'operation': 'CLICK', 'value': ''}
        a, _ = convert(first)
        b, _ = convert(second)
        self.assertEqual(a['messages'], b['messages'])
        self.assertNotEqual(a['gold'], b['gold'])
        self.assertNotIn('Boston', a['completion'])

    def test_candidates_are_not_forced_to_include_gold(self):
        elements, _ = compact_html(''.join(f'<button backend_node_id="{i}">Item {i}</button>' for i in range(80)))
        selected = rank_candidates(elements, 'Item 79', [], limit=8)
        self.assertEqual(len(selected), 8)
        self.assertIn('e79', {e['ref'] for e in selected})
        self.assertNotIn('e70', {e['ref'] for e in selected})

    def test_website_split_stable_and_test_source_rejected(self):
        self.assertEqual(split_for('site-a'), split_for('site-a'))
        f = self.fixture()
        f['source_split'] = 'test'
        with self.assertRaises(ValueError):
            convert(f)

    def test_sensitive_and_final_submit_not_promoted(self):
        f = self.fixture()
        f['input']['goal'] = 'email test@example.com'
        self.assertEqual(convert(f)[1], 'sensitive_content')
        f = self.fixture()
        f['input']['observation']['html'] = '<button backend_node_id="1">Submit application</button>'
        f['target']['operation'] = 'CLICK'
        self.assertEqual(convert(f)[1], 'external_write_action')

    def test_schema_rejects_code_paths_and_unknown_refs(self):
        observation = {'elements': [{'ref': 'e1'}]}
        for action in [{'action': 'eval', 'element_ref': 'e1'}, {'action': 'click', 'element_ref': 'e2'},
                       {'action': 'fill', 'element_ref': 'e1', 'value': 'invented'}, {'action': 'done', 'element_ref': 'e1'}]:
            with self.assertRaises(ValueError):
                validate_action(action, observation)

    def test_official_serialized_aria_and_input_state_are_preserved(self):
        html = ('<input backend_node_id="1" type="text" aria_label="Destination" aria_description="Choose city" value="old" input_value="Boston">'
                '<input backend_node_id="2" type="checkbox" aria_label="Window seat" input_checked="true">'
                '<option backend_node_id="3" option_selected="true">Morning</option>'
                '<div backend_node_id="4" aria_role="button" aria_label="Open dates" aria_expanded="true"></div>')
        elements, refs = compact_html(html)
        by_ref = {e['ref']: e for e in elements}
        self.assertEqual(by_ref[refs['1']]['name'], 'Destination')
        self.assertEqual(by_ref[refs['1']]['description'], 'Choose city')
        self.assertEqual(by_ref[refs['1']]['value'], 'Boston')
        self.assertTrue(by_ref[refs['2']]['checked'])
        self.assertTrue(by_ref[refs['3']]['selected'])
        self.assertEqual(by_ref[refs['4']]['expanded'], 'true')

    def test_empty_current_value_does_not_restore_stale_html_default(self):
        elements, _ = compact_html('<input backend_node_id="1" aria_label="Search" input_value="" value="old">')
        self.assertNotIn('value', elements[0])


if __name__ == '__main__':
    unittest.main()
