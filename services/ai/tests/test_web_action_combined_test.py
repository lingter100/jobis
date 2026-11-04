import importlib.util
import unittest
from pathlib import Path

from app.ai import web_action_compact as compact
from app.ai import web_action_observation as v3


class CombinedFrozenTestChecks(unittest.TestCase):
    def test_v4_preserves_logical_observation_and_original_gold(self):
        observation = v3.normalize({'goal': 'Complete approved fields', 'elements': [
            {'ref': 'e1', 'tag': 'input', 'type': 'text', 'label': 'name', 'required': False},
            {'ref': 'e2', 'tag': 'input', 'type': 'file', 'name': 'resume', 'accept': ['.pdf']}]})
        row = {'id': 'unchanged', 'observation': observation, 'gold': {'action': 'fill', 'element_ref': 'e1'}}
        converted = {**row, 'messages': compact.messages(observation)}
        self.assertEqual(converted['id'], row['id'])
        self.assertEqual(converted['gold'], row['gold'])
        self.assertEqual(compact.unpack(compact.pack(observation)), observation)
        self.assertFalse(observation['elements'][0]['required'])
        self.assertEqual(observation['elements'][1]['constraints']['accept'], ['.pdf'])

    def test_standalone_helper_import_does_not_start_model_or_browser(self):
        path = Path(__file__).parents[1]/'modeling/form_agent/web_action_combined_test.py'
        spec = importlib.util.spec_from_file_location('combined_frozen_test_helper', path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.combo.material_role('file', 'text_new_file_old'), 'file_material')
        self.assertEqual(module.combo.material_role('textarea', 'text_new_file_old'), 'text_material')


if __name__ == '__main__':
    unittest.main()
