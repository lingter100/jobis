import copy
import json
import tempfile
import unittest
from pathlib import Path

from app.ai import web_action_observation as v3
from modeling.form_agent import web_action_observation_v4 as v4
from modeling.form_agent import web_action_v4_train as training
from modeling.form_agent.matching import messages as material_messages
from modeling.form_agent.web_action_v4_data import MIX_SCHEMA, digest, sha


def records(split):
    observation = v3.normalize({'goal': split, 'elements': [
        {'ref': 'e1', 'tag': 'input', 'name': '이메일', 'type': 'email', 'value_present': False}]})
    action = {'id': 'action-'+split, 'split': split, 'task_id': split, 'website': split,
              'observation': v4.pack(observation), 'messages': v4.messages(observation),
              'gold': {'action': 'fill', 'element_ref': 'e1'},
              'completion': '{\n "action": "fill", "element_ref": "e1"\n}'}
    field = {'kind': 'text', 'label': split}
    material = {'id': 'material-'+split, 'split': split, 'family': split, 'field': field,
                'candidates': [], 'messages': material_messages(field, []), 'gold': None,
                'completion': '{"material_ref":"__none__"}'}
    rows = []
    for kind, source in (('action', action), ('material', material)):
        source['input_sha256'] = digest(source['messages'])
        rows.append({'id': source['id'], 'split': split, 'task_kind': kind, 'source_row': source,
                     'messages': source['messages'], 'completion': source['completion'],
                     'input_sha256': source['input_sha256']})
    return rows


class V4TrainingTests(unittest.TestCase):
    def test_original_targets_and_both_task_types_are_required(self):
        train, dev = records('train'), records('dev')
        training.validate_rows(train, dev)
        changed = copy.deepcopy(train)
        changed[0]['completion'] = '{"action":"done","element_ref":null}'
        with self.assertRaisesRegex(ValueError, 'WRAPPER_CHANGED'):
            training.validate_rows(changed, dev)
        with self.assertRaisesRegex(ValueError, 'TASK_MISSING'):
            training.validate_rows(train[:1], dev)

    def test_cross_site_leak_and_false_completion_are_rejected(self):
        train, dev = records('train'), records('dev')
        dev[0]['source_row']['website'] = 'train'
        with self.assertRaisesRegex(ValueError, 'CROSS_SPLIT_WEBSITE'):
            training.validate_rows(train, dev)
        changed = records('train')
        changed[0]['completion'] = '{"action":"done","element_ref":null}'
        changed[0]['source_row'].update(completion=changed[0]['completion'],
                                       gold={'action': 'done', 'element_ref': None})
        with self.assertRaisesRegex(ValueError, 'DONE_EVIDENCE_MISSING'):
            training.validate_rows(changed, records('dev'))

    def test_cpu_proof_is_bound_to_data_and_actual_tokenizer_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data, model = root/'data', root/'model'
            data.mkdir()
            model.mkdir()
            report = {'schema': MIX_SCHEMA, 'observation_schema': v4.SCHEMA, 'test_read': False,
                      'labels_changed': 0, 'truncated_rows': 0, 'original_splits_preserved': True,
                      'rows': {}, 'by_task_kind': {}, 'data_sha256': {}}
            for split in ('train', 'dev'):
                path = data/(split+'.jsonl')
                path.write_text(''.join(json.dumps(row)+'\n' for row in records(split)), encoding='utf-8')
                report['rows'][split] = 2
                report['by_task_kind'][split] = {'action': 1, 'material': 1}
                report['data_sha256'][split] = sha(path)
            (data/'report.json').write_text(json.dumps(report), encoding='utf-8')
            # 시험 파일을 실수로 읽으면 즉시 실패한다.
            (data/'test.jsonl').write_text('DO NOT READ TEST', encoding='utf-8')
            token_files = {}
            for name in ('tokenizer.json', 'tokenizer_config.json', 'chat_template.jinja'):
                (model/name).write_text('synthetic '+name, encoding='utf-8')
                token_files[name] = sha(model/name)
            proof = {'schema': 'v4-cpu-preparation.v1', 'gpu_calls': 0, 'weights_loaded': False,
                     'test_read': False, 'truncation': False, 'training_started': False,
                     'mix_report_sha256': sha(data/'report.json'), 'tokenizer_files': token_files,
                     'splits': {split: {'rows': 2, 'over4096': 0, 'maximum': 100} for split in ('train', 'dev')}}
            path = root/'preparation.json'
            path.write_text(json.dumps(proof), encoding='utf-8')
            self.assertEqual(len(training.validate_preparation(data, model, path)['train']), 2)
            (model/'tokenizer.json').write_text('changed', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'TOKENIZER_CHANGED'):
                training.validate_preparation(data, model, path)
            (model/'tokenizer.json').write_text('synthetic tokenizer.json', encoding='utf-8')
            proof['splits']['train']['maximum'] = 4097
            path.write_text(json.dumps(proof), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'TOKEN_CAPACITY_UNCONFIRMED'):
                training.validate_preparation(data, model, path)
            (data/'report.json').write_text('{}', encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'CPU_PROOF_CHANGED'):
                training.validate_preparation(data, model, path)


if __name__ == '__main__':
    unittest.main()
