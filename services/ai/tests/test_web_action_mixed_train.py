import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from app.ai.web_action_observation import messages, normalize
from modeling.form_agent import web_action_mixed_train as mixed
from modeling.form_agent.matching import messages as material_messages


def action(split):
    observation = normalize({'goal': 'test '+split, 'elements': [
        {'ref': 'e1', 'tag': 'input', 'name': 'Name', 'type': 'text', 'value_present': False}]})
    prompt = messages(observation)
    return {'id': split, 'split': split, 'task_id': split, 'website': split+'.example',
            'observation': observation, 'messages': prompt, 'input_sha256': mixed.digest(prompt),
            'gold': {'action': 'fill', 'element_ref': 'e1'},
            'completion': '{\n  "action": "fill", "element_ref": "e1"\n}'}


def material(split):
    field = {'kind': 'text', 'label': split+' example'}
    prompt = material_messages(field, [])
    return {'id': split, 'split': split, 'family': split, 'field': field, 'candidates': [],
            'messages': prompt, 'input_sha256': mixed.digest(prompt), 'gold': None,
            'completion': '{"material_ref":"__none__"}', 'replay_verified': True}


def source(root, kind):
    root.mkdir()
    rows = {split: [(action if kind == 'action' else material)(split)] for split in ('train', 'dev')}
    report = {'schema': 'test-action-v3' if kind == 'action' else 'dom-selection-data.v1',
              'synthetic_only': True, 'replay_verified': True, 'rows': {'train': 1, 'dev': 1}, 'data_sha256': {}}
    for split, values in rows.items():
        raw = (json.dumps(values[0])+'\n').encode()
        (root/(split+'.jsonl')).write_bytes(raw)
        report['data_sha256'][split] = hashlib.sha256(raw).hexdigest()
    (root/'report.json').write_text(json.dumps(report), encoding='utf-8')
    # 실수로 시험 자료를 읽으면 즉시 JSON 오류가 나는 감시 파일이다.
    (root/'test.jsonl').write_text('DO NOT OPEN TEST', encoding='utf-8')
    return rows


class MixedTrainingTests(unittest.TestCase):
    def test_duplicate_targets_keep_original_and_ambiguous_inputs_are_quarantined(self):
        first = action('train')
        second = copy.deepcopy(first)
        second['id'] = 'same-target'
        second['completion'] = json.dumps(second['gold'])
        kept, exclusions = mixed.distinct_inputs([first, second])
        self.assertEqual(kept, [first])
        self.assertEqual(exclusions[0]['excluded_ids'], ['same-target'])
        second['completion'] = '{"action":"needs_user_input","element_ref":null}'
        kept, exclusions = mixed.distinct_inputs([first, second])
        self.assertEqual(kept, [])
        self.assertEqual(exclusions[0]['reason'], 'multiple_recorded_targets')
        self.assertEqual(first['completion'], '{\n  "action": "fill", "element_ref": "e1"\n}')

    def test_verified_sources_keep_completion_split_and_previous_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original = source(root/'action', 'action')
            source(root/'material', 'material')
            report = mixed.build([root/'action'], root/'material', root/'mix')
            self.assertEqual(report['rows'], {'train': 2, 'dev': 2})
            self.assertFalse(report['test_opened'])
            train = mixed.load_rows(root/'mix', 'train')
            dev = mixed.load_rows(root/'mix', 'dev')
            mixed.validate_rows(train, dev)
            self.assertEqual(train[0]['completion'], original['train'][0]['completion'])
            before = (root/'mix'/'train.jsonl').read_bytes()
            with self.assertRaisesRegex(ValueError, 'OUTPUT_EXISTS'):
                mixed.build([root/'action'], root/'material', root/'mix')
            self.assertEqual(before, (root/'mix'/'train.jsonl').read_bytes())
            (root/'action'/'train.jsonl').write_bytes(before)
            with self.assertRaisesRegex(ValueError, 'HASH_MISMATCH'):
                mixed.build([root/'action'], root/'material', root/'changed')

    def test_cross_split_target_leakage_and_false_done_are_rejected(self):
        train, dev = action('train'), action('dev')
        dev['website'] = train['website']
        with self.assertRaisesRegex(ValueError, 'SPLIT_LEAKAGE'):
            mixed.validate_actions([train], [dev])
        dev = action('dev')
        false_done = copy.deepcopy(train)
        false_done['gold'] = {'action': 'done', 'element_ref': None}
        false_done['completion'] = json.dumps(false_done['gold'])
        with self.assertRaisesRegex(ValueError, 'DONE_WITHOUT_MACHINE_EVIDENCE'):
            mixed.validate_actions([false_done], [dev])
        false_done['observation']['execution_state'] = {'save_status': 'acknowledged', 'readback_status': 'verified'}
        false_done['messages'] = messages(false_done['observation'])
        false_done['input_sha256'] = mixed.digest(false_done['messages'])
        mixed.validate_actions([false_done], [dev])


if __name__ == '__main__':
    unittest.main()
