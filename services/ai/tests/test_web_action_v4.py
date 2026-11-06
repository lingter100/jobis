import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app.ai import web_action_observation as v3
from modeling.form_agent import web_action_observation_v4 as v4
from modeling.form_agent import web_action_v4_data as data
from modeling.form_agent.matching import messages as material_messages
from modeling.form_agent.web_action_v4_probe import ProbePolicy


def action(split):
    observation = v3.normalize({'goal': 'synthetic '+split, 'elements': [
        {'ref': 'e0', 'tag': 'input', 'name': '원문\n 그대로', 'context': '학력 1', 'type': 'text', 'value_present': None},
        {'ref': 'e1', 'tag': 'select', 'name': '학교', 'context': '학력 1', 'options': ['선택'+str(i) for i in range(256)],
         'selected_indices': [255], 'checked': False, 'disabledOptions': [254]}]})
    prompts = v3.messages(observation)
    gold = {'action': 'fill', 'element_ref': 'e0'}
    return {'id': split, 'task_id': split, 'website': split, 'split': split, 'source_kind': 'mind2web',
            'observation': observation, 'messages': prompts, 'input_sha256': data.digest(prompts),
            'gold': gold, 'completion': json.dumps(gold, indent=2)}


def save_source(root, rows, kind='action'):
    root.mkdir()
    report = {'schema': 'web-action.v3-reserialization.v1' if kind == 'action' else 'dom-selection-data.v1',
              'source_kind': 'mind2web', 'synthetic_only': True, 'replay_verified': True, 'rows': {}, 'data_sha256': {}}
    for split, values in rows.items():
        path = root/(split+'.jsonl')
        path.write_text(''.join(json.dumps(row)+'\n' for row in values), encoding='utf-8')
        report['rows'][split], report['data_sha256'][split] = len(values), data.sha(path)
    (root/'report.json').write_text(json.dumps(report), encoding='utf-8')
    (root/'test.jsonl').write_text('NOT JSON. TEST MUST NOT BE OPENED.', encoding='utf-8')


class ObservationV4Tests(unittest.TestCase):
    def test_roundtrip_retains_null_false_unicode_and_all_options(self):
        original = action('train')['observation']
        compact = v4.pack(original)
        self.assertEqual(v4.canonical(v4.unpack(compact)), v4.canonical(original))
        self.assertEqual(v4.unpack(compact)['elements'][1]['options'][-1], '선택255')
        self.assertIsNone(v4.unpack(compact)['elements'][0]['value_present'])
        self.assertIs(v4.unpack(compact)['elements'][1]['checked'], False)
        self.assertEqual(v3.messages(original)[0]['content'], v3.SYSTEM_V3)
        self.assertNotEqual(v4.messages(original)[0]['content'], v3.SYSTEM_V3)
        compact['elements'][1]['options'] = ['changed']
        self.assertEqual(original['elements'][1]['options'][-1], '선택255')

    def test_probe_changes_only_representation_before_same_backend(self):
        original = action('dev')['observation']
        for version in ('v3', 'v4'):
            with patch('modeling.form_agent.web_action_v4_probe.infer',
                       return_value=('{"action":"fill","element_ref":"e0"}', {})) as backend:
                policy = ProbePolicy('http://127.0.0.1:1/v1', 'same-checkpoint', version)
                policy.choose(original)
                prompts = backend.call_args.args[2]
                expanded = json.loads(prompts[1]['content'])
                if version == 'v4':
                    expanded = v4.unpack(expanded)
                self.assertEqual(v4.canonical(expanded), v4.canonical(original))
                self.assertEqual(backend.call_args.args[:2], ('http://127.0.0.1:1/v1', 'same-checkpoint'))
                self.assertEqual(policy.observation_schema, 'v3')

    def test_bad_dictionary_and_extra_metadata_are_rejected(self):
        packed = v4.pack(action('train')['observation'])
        mutations = [lambda x: x.update(script='forbidden'),
                     lambda x: x['elements'][0].update(context_ref=999),
                     lambda x: x['elements'][0].update(context_ref=True),
                     lambda x: x['elements'][0].update(ref='e1'),
                     lambda x: x['element_defaults'].update(ref='e2'),
                     lambda x: x['context_table'].append(x['context_table'][0]),
                     lambda x: x['elements'][0].update(unknown_metadata='not silently dropped')]
        for mutate in mutations:
            changed = copy.deepcopy(packed)
            mutate(changed)
            with self.assertRaises(ValueError):
                v4.unpack(changed)
        original = action('train')['observation']
        original['elements'][0]['new_key'] = 'preserve or reject'
        with self.assertRaisesRegex(ValueError, 'NOT_NORMALIZED'):
            v4.pack(original)

    def test_convert_deduplicates_same_gold_and_quarantines_conflicts_without_test(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            row, dev = action('train'), action('dev')
            duplicate = {**row, 'id': 'duplicate'}
            conflict = copy.deepcopy(row)
            conflict.update(id='conflict', task_id='other-task', website='other-site')
            conflict['observation']['goal'] = 'different input'
            conflict['messages'] = v3.messages(conflict['observation'])
            conflict['input_sha256'] = data.digest(conflict['messages'])
            other = {**conflict, 'id': 'second-conflict', 'gold': {'action': 'needs_user_input', 'element_ref': None},
                     'completion': '{"action":"needs_user_input","element_ref":null}'}
            save_source(root/'source', {'train': [row, duplicate, conflict, other], 'dev': [dev]})
            report = data.convert(root/'source', root/'out')
            self.assertEqual(report['rows'], {'train': 1, 'dev': 1})
            self.assertEqual({entry['reason'] for entry in report['duplicate_exclusions']['train']},
                             {'identical_input_and_target', 'multiple_recorded_targets'})
            converted = json.loads((root/'out/train.jsonl').read_text(encoding='utf-8'))
            self.assertEqual(converted['completion'], row['completion'])
            self.assertFalse(report['test_read'])
            with self.assertRaisesRegex(ValueError, 'PRESERVE'):
                data.convert(root/'source', root/'out')
            save_source(root/'leak', {'train': [row], 'dev': [{**dev, 'website': row['website']}]})
            with self.assertRaisesRegex(ValueError, 'CROSS_SPLIT_WEBSITE'):
                data.convert(root/'leak', root/'leak-out')

    def test_mix_keeps_material_prompt_and_completion_unchanged(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            save_source(root/'source', {split: [action(split)] for split in ('train', 'dev')})
            data.convert(root/'source', root/'v4')
            materials = {}
            for split in ('train', 'dev'):
                field = {'kind': 'text', 'label': 'material '+split}
                prompts = material_messages(field, [])
                materials[split] = [{'id': split, 'split': split, 'family': split,
                    'field': field, 'candidates': [], 'messages': prompts, 'input_sha256': data.digest(prompts),
                    'gold': None, 'completion': '{"material_ref":"__none__"}'}]
            save_source(root/'materials', materials, 'material')
            report = data.build_mix([root/'v4'], root/'materials', root/'mix')
            self.assertEqual(report['rows'], {'train': 2, 'dev': 2})
            mixed = [json.loads(row) for row in (root/'mix/train.jsonl').read_text(encoding='utf-8').splitlines()]
            self.assertEqual(mixed[1]['messages'], materials['train'][0]['messages'])
            self.assertEqual(mixed[1]['completion'], materials['train'][0]['completion'])


if __name__ == '__main__':
    unittest.main()
