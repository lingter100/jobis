"""공식 대체 정답·실제 누락을 섞지 않는 감사 경계."""

import json
import tempfile
import unittest
from pathlib import Path

from modeling.form_agent.mind2web_positive_audit import array_items, candidate_audit, labels


class PositiveAuditTests(unittest.TestCase):
    def test_streaming_keeps_task_objects_and_rejects_trailing_content(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'tasks.json'
            values = [{'site': 'a', 'text': '괄호 } 및 쉼표 ,'}, {'site': 'b'}]
            path.write_text(json.dumps(values, ensure_ascii=False), encoding='utf-8')
            self.assertEqual(list(array_items(path, chunk_size=3)), values)
            path.write_text('[{}]{}', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'TRAILING'):
                list(array_items(path, chunk_size=2))

    def test_positive_alternatives_are_not_missing_or_ambiguous(self):
        action = {'cleaned_html': '<button backend_node_id="7">Continue</button>',
                  'pos_candidates': [{'backend_node_id': '7', 'is_top_level_target': True}],
                  'operation': {'op': 'CLICK'}}
        result, valid = labels(action)
        self.assertEqual(result['category'], 'single_official_alternative_without_original')
        task = {'confirmed_task': 'Continue to details', 'action_reprs': []}
        self.assertTrue(candidate_audit(action, task, 0, valid)['policy_eligible_any_positive'])
        action['pos_candidates'] = []
        self.assertEqual(labels(action)[0]['category'], 'no_official_positive_in_cleaned')
        action['pos_candidates'] = [{'backend_node_id': '8'}]
        self.assertEqual(labels(action)[0]['category'], 'official_positive_missing_from_cleaned')

    def test_multiple_positives_preserve_set_without_injecting_candidates(self):
        action = {'cleaned_html': '<button backend_node_id="1">Details</button><span backend_node_id="2">Details</span>',
                  'pos_candidates': [{'backend_node_id': '1'}, {'backend_node_id': '2'}],
                  'operation': {'op': 'CLICK'}}
        result, valid = labels(action)
        self.assertEqual(result['category'], 'multiple_official_alternatives_without_original')
        self.assertEqual(valid, {'1', '2'})
        audit = candidate_audit(action, {'confirmed_task': 'Read details', 'action_reprs': []}, 0, valid)
        self.assertEqual(audit['observer_positive_count'], 1)
        self.assertEqual(audit['candidate_count'], 1)


if __name__ == '__main__':
    unittest.main()
