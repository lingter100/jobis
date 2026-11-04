"""공개 행동·결과 검증 양식·기존 자료 매칭을 원래 분할 그대로 혼합한다."""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

from app.ai.web_action_observation import SCHEMA, messages

from .selection_train import encode, validate_training_rows
from .selection_train import main as train
from .web_actions import validate_action

MAX_TOKENS = 3072
MIX_SCHEMA = 'web-action-material-mix.v1'


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def validate_actions(train_rows, dev_rows):
    if not train_rows or not dev_rows:
        raise ValueError('EMPTY_ACTION_SPLIT')
    for key in ('id', 'task_id', 'website', 'input_sha256'):
        if {row[key] for row in train_rows} & {row[key] for row in dev_rows}:
            raise ValueError('ACTION_SPLIT_LEAKAGE')
    for split, rows in (('train', train_rows), ('dev', dev_rows)):
        for row in rows:
            observation = row['observation']
            if (row['split'] != split or observation.get('schema_version') != SCHEMA
                    or row['messages'] != messages(observation)
                    or row['input_sha256'] != digest(row['messages'])
                    or validate_action(json.loads(row['completion']), observation) != row['gold']):
                raise ValueError('ACTION_INPUT_OR_TARGET_INVALID')
            if row['gold']['action'] == 'done' and observation.get('execution_state') != {
                    'save_status': 'acknowledged', 'readback_status': 'verified'}:
                raise ValueError('DONE_WITHOUT_MACHINE_EVIDENCE')


def validate_rows(train_rows, dev_rows):
    if not train_rows or not dev_rows:
        raise ValueError('EMPTY_MIX_SPLIT')
    for split, rows in (('train', train_rows), ('dev', dev_rows)):
        if any(row['split'] != split or row['task_kind'] not in {'action', 'material'}
               or row['messages'] != row['source_row']['messages']
               or row['completion'] != row['source_row']['completion']
               or row['input_sha256'] != digest(row['messages']) for row in rows):
            raise ValueError('MIX_WRAPPER_CHANGED')
        for key in ('id', 'input_sha256'):
            if len({row[key] for row in rows}) != len(rows):
                raise ValueError('DUPLICATE_MIX_ROW')
    if {row['input_sha256'] for row in train_rows} & {row['input_sha256'] for row in dev_rows}:
        raise ValueError('MIX_SPLIT_LEAKAGE')
    for kind, validator in (('action', validate_actions), ('material', validate_training_rows)):
        groups = [[row['source_row'] for row in rows if row['task_kind'] == kind]
                  for rows in (train_rows, dev_rows)]
        validator(*groups)


def read_source(root, split):
    if split not in {'train', 'dev'}:
        raise ValueError('TEST_NOT_ALLOWED')
    report = json.loads((root/'report.json').read_text(encoding='utf-8'))
    raw = (root/(split+'.jsonl')).read_bytes()
    if hashlib.sha256(raw).hexdigest() != report['data_sha256'][split]:
        raise ValueError('SOURCE_DATA_HASH_MISMATCH')
    rows = [json.loads(line) for line in raw.decode('utf-8').splitlines()]
    if len(rows) != report['rows'][split] or any(row['split'] != split for row in rows):
        raise ValueError('SOURCE_SPLIT_INVALID')
    return rows, report


def distinct_inputs(rows):
    """관찰 축약 뒤 같은 문제가 된 행을 중복 학습하지 않고 다른 정답은 모두 격리한다."""
    groups = defaultdict(list)
    for row in rows:
        groups[row['input_sha256']].append(row)
    kept, exclusions = [], []
    for sha256, group in groups.items():
        targets = {digest(json.loads(row['completion'])) for row in group}
        if len(targets) > 1:
            exclusions.append({'input_sha256': sha256, 'reason': 'multiple_recorded_targets',
                               'excluded_ids': [row['id'] for row in group], 'kept_id': None})
        else:
            kept.append(group[0])
            if len(group) > 1:
                exclusions.append({'input_sha256': sha256, 'reason': 'identical_input_and_target',
                                   'excluded_ids': [row['id'] for row in group[1:]], 'kept_id': group[0]['id']})
    return kept, exclusions


def build(action_sources, material_source, out):
    """자료·정답을 재생성하지 않고 검증된 행만 감싼다. 시험 자료는 열지 않는다."""
    if out.exists():
        raise ValueError('OUTPUT_EXISTS_PRESERVE_PREVIOUS')
    if not action_sources or len({p.resolve() for p in action_sources}) != len(action_sources):
        raise ValueError('ACTION_SOURCES_INVALID')
    rows = {'train': [], 'dev': []}
    sources = []
    for index, (kind, root) in enumerate([('action', path) for path in action_sources]
                                       + [('material', material_source)]):
        source_id = kind+'-'+str(index)
        source_meta = {'source_id': source_id, 'task_kind': kind,
                       'report_sha256': hashlib.sha256((root/'report.json').read_bytes()).hexdigest()}
        for split in ('train', 'dev'):
            original, report = read_source(root, split)
            if kind == 'material' and (report['schema'] != 'dom-selection-data.v1'
                                      or not report.get('synthetic_only') or not report.get('replay_verified')):
                raise ValueError('MATERIAL_SOURCE_UNVERIFIED')
            source_meta[split] = {'rows': len(original), 'sha256': report['data_sha256'][split]}
            for row in original:
                rows[split].append({'id': source_id+':'+row['id'], 'split': split, 'task_kind': kind,
                                    'source_id': source_id, 'source_row': row, 'messages': row['messages'],
                                    'completion': row['completion'], 'input_sha256': row['input_sha256']})
        sources.append(source_meta)
    if {row['input_sha256'] for row in rows['train']} & {row['input_sha256'] for row in rows['dev']}:
        raise ValueError('SOURCE_MIX_SPLIT_LEAKAGE')
    original_counts = {split: len(records) for split, records in rows.items()}
    exclusions = {}
    for split in ('train', 'dev'):
        rows[split], exclusions[split] = distinct_inputs(rows[split])
    validate_rows(rows['train'], rows['dev'])
    out.mkdir(parents=True)
    hashes = {}
    for split, records in rows.items():
        raw = ''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in records).encode('utf-8')
        (out/(split+'.jsonl')).write_bytes(raw)
        hashes[split] = hashlib.sha256(raw).hexdigest()
    report = {'schema': MIX_SCHEMA, 'observation_schema': SCHEMA, 'sources': sources,
              'original_rows': original_counts, 'duplicate_exclusions': exclusions,
              'rows': {split: len(records) for split, records in rows.items()},
              'by_task_kind': {split: dict(Counter(row['task_kind'] for row in records))
                               for split, records in rows.items()},
              'max_input_tokens': MAX_TOKENS, 'truncation': False, 'test_opened': False,
              'original_splits_preserved': True, 'validated_inputs': True, 'tokenizer_checked': False,
              'data_sha256': hashes}
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


def load_rows(root, split):
    rows, report = read_source(root, split)
    if (report.get('schema') != MIX_SCHEMA or report.get('observation_schema') != SCHEMA
            or report.get('max_input_tokens') != MAX_TOKENS or report.get('test_opened') is not False
            or report.get('truncation') is not False or report.get('validated_inputs') is not True):
        raise ValueError('MIX_REPORT_INVALID')
    return rows


def encode_row(processor, row):
    return encode(processor, row, max_tokens=MAX_TOKENS)


if __name__ == '__main__':
    import sys

    if sys.argv[1:2] == ['build']:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument('command', choices=['build'])
        parser.add_argument('--actions', type=Path, action='append', required=True)
        parser.add_argument('--materials', type=Path, required=True)
        parser.add_argument('--out', type=Path, required=True)
        args = parser.parse_args()
        print(json.dumps(build(args.actions, args.materials, args.out), ensure_ascii=False))
    else:
        train(validate_rows=validate_rows, encoder=encode_row, loader=load_rows)
