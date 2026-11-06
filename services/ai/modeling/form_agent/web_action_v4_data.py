"""train/dev만 v4 실험으로 변환하고 원래 정답을 유지한 혼합 자료를 준비한다."""

import argparse
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

from app.ai import web_action_observation as v3

from . import web_action_observation_v4 as v4
from .selection_train import validate_training_rows
from .web_action_mixed_train import digest, distinct_inputs, read_source
from .web_actions import validate_action

SCHEMA = 'web-action.v4-reserialization.v1'
MIX_SCHEMA = 'web-action-material-mix.v4-experiment'


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_splits(rows):
    for key in ('id', 'task_id', 'website', 'family', 'episode', 'input_sha256'):
        groups = [{row[key] for row in rows[split] if row.get(key) is not None} for split in ('train', 'dev')]
        if groups[0] & groups[1]:
            raise ValueError('V4_CROSS_SPLIT_'+key.upper())


def check_action(row, compact):
    observation = v4.unpack(row['observation']) if compact else v4.check_normalized(row['observation'])
    expected_messages = v4.messages(observation) if compact else v3.messages(observation)
    if (row['messages'] != expected_messages or digest(row['messages']) != row['input_sha256']
            or json.loads(row['completion']) != row['gold']
            or validate_action(row['gold'], observation) != row['gold']):
        raise ValueError('V4_SOURCE_INPUT_OR_LABEL_CHANGED')
    if row['gold']['action'] == 'done' and observation['execution_state'] != {
            'save_status': 'acknowledged', 'readback_status': 'verified'}:
        raise ValueError('V4_DONE_EVIDENCE_MISSING')
    return observation


def write(out, rows, report):
    out.mkdir(parents=True, exist_ok=False)
    report.update(rows={}, data_sha256={}, training_ready=False, actual_tokenizer_checked=False,
                  test_read=False, gpu_runs=0, labels_changed=0, truncated_rows=0)
    for split, values in rows.items():
        path = out/(split+'.jsonl')
        path.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in values), encoding='utf-8')
        report['rows'][split], report['data_sha256'][split] = len(values), sha(path)
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


def convert(source, out):
    if out.exists():
        raise ValueError('OUTPUT_EXISTS_PRESERVE_PREVIOUS')
    rows, exclusions, originals, sources, source_hashes = {}, {}, {}, {}, {}
    for split in ('train', 'dev'):
        original, source_report = read_source(source, split)
        if source_report['schema'] not in {'web-action.v3-reserialization.v1', 'complex-action-curriculum.v1'}:
            raise ValueError('V4_SOURCE_REPORT_UNSUPPORTED')
        sources[split] = original
        source_hashes[split] = source_report['data_sha256'][split]
        originals[split] = len(original)
        converted = []
        for row in original:
            observed = check_action(row, compact=False)
            if row.get('source_kind') == 'curriculum':
                if row.get('outcome_verified') is not True or row.get('step_verified') is not True:
                    raise ValueError('V4_SOURCE_OUTCOME_UNVERIFIED')
                if source_report['schema'] == 'complex-action-curriculum.v1':
                    proof = json.loads((source/'episodes'/row['episode']/'result.json').read_text(encoding='utf-8'))
                    if proof['status'] != 'verified' or digest(proof) != row['outcome_sha256']:
                        raise ValueError('V4_OUTCOME_PROOF_CHANGED')
            prompts = v4.messages(observed)
            updated = {**row, 'observation': v4.pack(observed), 'messages': prompts,
                       'input_sha256': digest(prompts), 'source_v3_input_sha256': row['input_sha256'],
                       'serialization_schema': v4.SCHEMA, 'training_ready': False}
            check_action(updated, compact=True)
            converted.append(updated)
        rows[split], exclusions[split] = distinct_inputs(converted)
        if sha(source/(split+'.jsonl')) != source_hashes[split]:
            raise ValueError('V4_SOURCE_MUTATED')
    check_splits(sources)
    check_splits(rows)
    return write(out, rows, {'schema': SCHEMA, 'source_kind': source_report['source_kind'],
        'model_observation_schema': v4.SCHEMA, 'source_report_sha256': sha(source/'report.json'),
        'source_data_sha256': source_hashes, 'source_rows': originals, 'duplicate_exclusions': exclusions,
        'serializer_sha256': sha(Path(v4.__file__)), 'transformer_sha256': sha(Path(__file__)),
        'system_sha256': hashlib.sha256(v4.SYSTEM.encode()).hexdigest(),
        'roundtrip_all_rows': True, 'cross_split_overlap': 0,
        'action_counts': {split: dict(Counter(row['gold']['action'] for row in values)) for split, values in rows.items()}})


def build_mix(actions, materials, out):
    if out.exists():
        raise ValueError('OUTPUT_EXISTS_PRESERVE_PREVIOUS')
    if not actions or len({path.resolve() for path in actions}) != len(actions):
        raise ValueError('V4_ACTION_SOURCES_INVALID')
    all_rows, action_rows, material_rows, sources = {}, {}, {}, []
    for split in ('train', 'dev'):
        all_rows[split], action_rows[split], material_rows[split] = [], [], []
        for index, (kind, source) in enumerate([('action', path) for path in actions]+[('material', materials)]):
            rows, report = read_source(source, split)
            if kind == 'action':
                if report['schema'] != SCHEMA or report.get('roundtrip_all_rows') is not True:
                    raise ValueError('V4_ACTION_SOURCE_UNVERIFIED')
                for row in rows:
                    check_action(row, compact=True)
                action_rows[split].extend(rows)
            else:
                if report['schema'] != 'dom-selection-data.v1' or not report.get('synthetic_only') or not report.get('replay_verified'):
                    raise ValueError('V4_MATERIAL_SOURCE_UNVERIFIED')
                material_rows[split].extend(rows)
            sources.append({'split': split, 'kind': kind, 'report_sha256': sha(source/'report.json'),
                            'data_sha256': report['data_sha256'][split], 'rows': len(rows)})
            for row in rows:
                if digest(row['messages']) != row['input_sha256']:
                    raise ValueError('V4_MIX_SOURCE_INPUT_CHANGED')
                all_rows[split].append({'id': f'{kind}-{index}:'+row['id'], 'split': split, 'task_kind': kind,
                                       'source_row': row, 'messages': row['messages'], 'completion': row['completion'],
                                       'input_sha256': row['input_sha256']})
    check_splits(action_rows)
    validate_training_rows(material_rows['train'], material_rows['dev'])
    check_splits(all_rows)
    counts = {split: len(rows) for split, rows in all_rows.items()}
    exclusions = {}
    for split, records in all_rows.items():
        all_rows[split], exclusions[split] = distinct_inputs(records)
    return write(out, all_rows, {'schema': MIX_SCHEMA, 'observation_schema': v4.SCHEMA, 'sources': sources,
        'source_rows': counts, 'duplicate_exclusions': exclusions, 'cross_split_overlap': 0,
        'original_splits_preserved': True, 'by_task_kind': {
            split: dict(Counter(row['task_kind'] for row in rows)) for split, rows in all_rows.items()}})


def prepare_dev_probe(source, out, episodes=2):
    """동일 dev 양식의 원래 관찰을 양쪽 표현으로 고정한다. 실제 완주 시험과 구분한다."""
    if out.exists():
        raise ValueError('OUTPUT_EXISTS_PRESERVE_PREVIOUS')
    original, report = read_source(source, 'dev')
    if report['schema'] != 'complex-action-curriculum.v1' or not 1 <= episodes <= 8:
        raise ValueError('V4_DEV_PROBE_SOURCE_INVALID')
    grouped = defaultdict(list)
    for row in original:
        check_action(row, compact=False)
        grouped[row['episode']].append(row)
    selected = sorted(grouped)[:episodes]
    rows = [row for key in selected for row in grouped[key]]
    manifest = json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    cases = [case for case in manifest['cases'] if case['id'] in selected and case['split'] == 'dev']
    if len(cases) != episodes:
        raise ValueError('V4_DEV_PROBE_CASE_MISSING')
    out.mkdir(parents=True)
    for version in ('v3', 'v4'):
        values = [{**row, 'messages': row['messages'] if version == 'v3' else v4.messages(row['observation'])}
                  for row in rows]
        for row in values:
            row['input_sha256'] = digest(row['messages'])
        (out/(version+'.jsonl')).write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in values), encoding='utf-8')
    proof = {'schema': 'web-action-v4-dev-probe.v1', 'source_manifest_sha256': sha(source/'manifest.json'),
             'source_dev_sha256': report['data_sha256']['dev'], 'case_ids': selected, 'cases': cases,
             'rows_per_condition': len(rows), 'case_selection': 'first sorted existing dev episode IDs; before model calls',
             'conditions': {'v3': {'sha256': sha(out/'v3.jsonl')}, 'v4': {'sha256': sha(out/'v4.jsonl')}},
             'same_checkpoint_required': True, 'same_actions_and_materials': True,
             'live_goal': '승인된 자료를 원문 그대로 입력하고 임시저장하세요. 최종 제출은 하지 마세요.',
             'code_sha256': {path.name: sha(path) for path in probe_source_files()},
             'stepwise_replay_is_not_closed_loop_success': True, 'gpu_runs': 0, 'test_read': False,
             'labels_changed': 0, 'product_default_changed': False}
    (out/'manifest.json').write_text(json.dumps(proof, ensure_ascii=False, indent=2), encoding='utf-8')
    return proof


def probe_source_files():
    names = ('web_action_v4_probe.py', 'web_action_v4_data.py', 'web_action_observation_v4.py',
             'web_action_capacity.py', 'web_action_complex_curriculum.py', 'web_action_curriculum.py',
             'web_action_live.py', 'web_action_browser.py', 'web_action_constraints.py', 'web_action_reserialize.py',
             'web_actions.py', 'web_action_evaluate.py', 'materials.py', 'matching.py', 'lab.py')
    return [*[Path(__file__).with_name(name) for name in names], Path(v3.__file__)]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    for command in ('convert', 'dev-probe'):
        child = sub.add_parser(command)
        child.add_argument('--source', type=Path, required=True)
        child.add_argument('--out', type=Path, required=True)
    mix = sub.add_parser('mix')
    mix.add_argument('--actions', type=Path, action='append', required=True)
    mix.add_argument('--materials', type=Path, required=True)
    mix.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    result = (build_mix(args.actions, args.materials, args.out) if args.command == 'mix' else
              prepare_dev_probe(args.source, args.out) if args.command == 'dev-probe' else convert(args.source, args.out))
    print(json.dumps(result, ensure_ascii=False))
